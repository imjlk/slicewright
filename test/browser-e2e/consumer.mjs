import { deepStrictEqual, ok, strictEqual } from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { chromium, firefox, webkit } from 'playwright-core';
import {
  checkSnapshot, domTarget, regionTarget, saveBrowserBaseline, writeBrowserArtifacts,
} from 'slicewright/browser';

import { verifyPixelRegions } from './regions-consumer.mjs';
import { verifyHtmlReport } from './report-consumer.mjs';
import { runKeyboardScenario } from './focus-consumer.mjs';
import { settleInitialPanel } from './stable-capture.mjs';
import {
  assertFreshBaseline, compareFreshBaseline, verifyFreshBaselineControls, writeFreshBaselineArtifacts,
} from './baseline-policy.mjs';

// This file runs from a newly installed consumer project. Its only product
// imports are public package exports, exactly as in an application's own test.
const directory = dirname(fileURLToPath(import.meta.url));
const execute = promisify(execFile);
const fixture = join(directory, 'fixture');
const output = process.argv[2];
ok(output, 'Supply an artifact output directory.');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = createServer((request, response) => {
  void (async () => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    const file = resolve(fixture, `.${decodeURIComponent(pathname === '/' ? '/index.html' : pathname)}`);
    if (!file.startsWith(fixture + sep)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const bytes = await readFile(file);
      response.writeHead(200, { 'content-type': mime[extname(file)] ?? 'application/octet-stream' });
      response.end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  })().catch((error) => {
    response.writeHead(500).end(String(error));
  });
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = server.address();
ok(address && typeof address === 'object');
const base = `http://127.0.0.1:${address.port}`;

async function restoreBaseline(path, environment, original) {
  const approved = structuredClone(original);
  await saveBrowserBaseline(path, original, { approved: true, environment });
  const { stdout } = await execute(process.execPath, [
    join(directory, 'baseline-loader.mjs'), path, environment,
  ], { cwd: directory, maxBuffer: 16 * 1024 * 1024, timeout: 30_000, windowsHide: true });
  const saved = JSON.parse(stdout);
  const restored = {
    measurement: saved.measurement,
    ...(saved.rendering === undefined ? {} : { rendering: saved.rendering }),
    clip: saved.clip,
    raster: {
      width: saved.raster.width,
      height: saved.raster.height,
      data: new Uint8Array(Buffer.from(saved.raster.rgba, 'base64')),
    },
  };
  deepStrictEqual(original, approved, 'Saving must not mutate the approved snapshot.');
  deepStrictEqual(restored, approved, 'The public loader must restore measurements, clip, and every RGBA byte.');
  return restored;
}

async function checkPositionedCapture(browser, engineOutput, position) {
  const context = await browser.newContext({
    viewport: { width: 640, height: 480 }, deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  try {
    await page.setContent(`<style>
      body { margin: 0; min-height: 3000px; }
      #target { position: ${position}; top: 20.5px; left: 13.25px;
        ${position === 'sticky' ? 'margin-left: 13.25px;' : ''}
        width: 125.5px; height: 84.25px; background: rgb(255, 0, 0); }
      </style><div style="height:400px"></div><div id="target"></div>`);
    await page.evaluate(() => window.scrollTo(0, 800));
    await settled(page);
    const target = domTarget(page, { root: page.locator('#target') });
    const before = await target.capture();
    deepStrictEqual(before.clip, { x: 13, y: 20, width: 126, height: 85 },
      `${position}: capture must enclose the fractional viewport CSS rectangle`);
    const center = (Math.floor(before.raster.height / 2) * before.raster.width +
      Math.floor(before.raster.width / 2)) * 4;
    deepStrictEqual(Array.from(before.raster.data.subarray(center, center + 4)), [255, 0, 0, 255],
      `${position}: capture must contain the visible target, not a document-coordinate neighbor`);
    await page.evaluate(() => window.scrollBy(0, 37));
    await settled(page);
    const actual = await target.capture();
    const report = checkSnapshot(actual, {
      reference: before, stableGeometry: { reference: before.measurement, tolerance: 0 },
    });
    await writeBrowserArtifacts(join(engineOutput, `capture-${position}`), {
      actual, reference: before, report,
    });
    deepStrictEqual(report.findings, [], `${position}: viewport-bound pixels must survive page scrolling`);
  } finally {
    await context.close();
  }
}

function targets(page, renderer) {
  let bound;
  if (renderer === 'dom') {
    bound = {
      panel: domTarget(page, {
        root: page.locator('#panel'),
        contentBox: page.locator('#content'),
        content: Object.fromEntries(['title', 'body', 'action', 'status'].map(
          (name) => [name, page.locator(`#${name}`)],
        )),
      }),
      action: domTarget(page, {
        root: page.locator('#action'),
        contentBox: page.locator('#action-content'),
        content: { label: page.locator('#action-label') },
      }),
    };
  } else {
    const target = (id) => regionTarget(page, {
      prepare: () => page.locator('#panel').scrollIntoViewIfNeeded(),
      measure: () => page.evaluate((name) => window.browserE2EFixture.measure(name), id),
    });
    bound = { panel: target('panel'), action: target('action') };
  }
  // Judge activation paint in the status region. A native focus-outline edge
  // elsewhere in the panel must not hide a stale status (observed on Windows).
  const status = regionTarget(page, {
    measure: async () => {
      const content = (await bound.panel.measure()).content?.status;
      ok(content, 'The fixture must expose a measured status region.');
      return { bounds: content.bounds, content: { status: content } };
    },
  });
  return { ...bound, status };
}

async function settled(page) {
  await page.evaluate(() => new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(done));
  }));
}

// The same scenario is used unchanged for both renderers and every fault. It
// only reads readiness/measurement instrumentation; no hook sets UI state.
async function scenario(page, bound, directory, scroll, baselineEnvironment) {
  const findings = [];
  async function verify(step, actual, options) {
    const report = checkSnapshot(actual, options);
    findings.push(...report.findings.map((finding) => ({ step, code: finding.code })));
    await writeBrowserArtifacts(join(directory, step), {
      actual, report,
      ...(options.reference ? { reference: options.reference } : {}),
      ...(options.changedFrom ? { changedFrom: options.changedFrom } : {}),
    });
    return report;
  }

  const firstPanel = await bound.panel.capture();
  const normal = await bound.action.capture();
  const scrollY = await page.evaluate(() => window.scrollY);
  const { snapshot: normalPanel, attempts: initialCaptureAttempts } = await settleInitialPanel(
    page, bound.panel, firstPanel, directory,
  );
  await verify('initial-panel', normalPanel, {
    contentFits: true,
    text: { status: 'Choose your next adventure.', action: 'Accept quest' },
  });
  await verify('initial-action', normal, { contentFits: true, text: { label: 'Accept quest' } });
  const baseline = baselineEnvironment === undefined ? undefined : await restoreBaseline(
    join(directory, 'baseline.json'), baselineEnvironment, normalPanel,
  );
  if (baseline) {
    const actual = await bound.panel.capture();
    const comparison = compareFreshBaseline(actual, baseline);
    await writeFreshBaselineArtifacts(join(directory, 'baseline-initial'), actual, baseline, comparison);
    assertFreshBaseline(actual, baseline, comparison);
  }
  strictEqual(normal.raster.width, normal.clip.width);
  strictEqual(normal.raster.height, normal.clip.height);
  strictEqual(normal.measurement.bounds.height, 52, 'Action geometry uses CSS pixels at both DPRs.');
  const documentTop = normal.measurement.bounds.y + scrollY;
  strictEqual(normal.clip.y, Math.floor(documentTop) - scrollY);
  strictEqual(normal.raster.height, Math.ceil(documentTop + 52) - Math.floor(documentTop),
    'Capture encloses document CSS coordinates at both DPRs and fractional scroll offsets.');
  await verify('stable-pixels', await bound.action.capture(), { reference: normal });

  if (scroll) {
    ok(await page.evaluate(() => window.scrollY > 0), 'Scrolled case must actually scroll.');
    const before = await bound.panel.capture();
    await page.evaluate(() => window.scrollBy(0, -24));
    await settled(page);
    const after = await bound.panel.capture();
    ok(before.measurement.bounds.y !== after.measurement.bounds.y, 'Scroll must change viewport coordinates.');
    await verify('scroll-pixels', after, {
      reference: before,
      stableGeometry: { reference: before.measurement, tolerance: 0.01 },
      contentFits: true,
    });
  }

  const stable = { reference: normal.measurement, tolerance: 0.1 };
  await bound.action.hover();
  await settled(page);
  const hover = await bound.action.capture();
  await verify('hover', hover, {
    changedFrom: normal, stableGeometry: stable, contentFits: true,
    text: { label: 'Accept quest' },
  });

  await bound.action.press();
  await settled(page);
  const pressed = await bound.action.capture();
  const pressedPanel = await bound.panel.capture();
  const pressedStatus = await bound.status.capture();
  await verify('pressed', pressed, {
    changedFrom: hover, stableGeometry: stable, contentFits: true,
    text: { label: 'Accept quest' },
  });

  await bound.action.release();
  await settled(page);
  const acceptedPanel = await bound.panel.capture();
  await verify('activation-panel', acceptedPanel, {
    changedFrom: pressedPanel,
    contentFits: true,
    text: { status: 'Quest accepted: 1', action: 'Accept quest' },
  });
  await verify('activation-status', await bound.status.capture(), {
    changedFrom: pressedStatus,
    text: { status: 'Quest accepted: 1' },
  });
  await verify('activation-action', await bound.action.capture(), {
    stableGeometry: stable, contentFits: true, text: { label: 'Accept quest' },
  });
  if (baseline) {
    const comparison = compareFreshBaseline(acceptedPanel, baseline);
    await writeFreshBaselineArtifacts(join(directory, 'baseline-activation'), acceptedPanel, baseline, comparison);
    ok(comparison.report.findings.some((finding) => finding.code === 'browser.pixels'),
      'Real activation must exceed the same explicit fresh-render tolerance.');
    await verify('baseline-changed', acceptedPanel, { changedFrom: baseline });
  }
  await bound.action.click();
  await settled(page);
  await verify('second-click', await bound.panel.capture(), {
    contentFits: true,
    text: { status: 'Quest accepted: 2' },
  });
  return {
    findings, initialCaptureAttempts,
    state: await page.evaluate(() => window.browserE2EFixture.getState()),
  };
}

const requiredFailure = {
  'missing-handler': { step: 'activation-panel', code: 'browser.text' },
  'stale-paint': { step: 'activation-status', code: 'browser.pixels-unchanged' },
  shift: { step: 'activation-action', code: 'browser.geometry' },
  clipping: { step: 'activation-panel', code: 'browser.content-overflow' },
  overlay: { step: 'hover', code: 'browser.pixels-unchanged' },
};

async function runCase(browser, engine, renderer, configuration, fault = 'none', persistBaseline = false) {
  const { width, deviceScaleFactor, scroll } = configuration;
  const name = `${renderer}-${width}-dpr${deviceScaleFactor}-${scroll ? 'scroll' : 'top'}-${fault}`;
  const context = await browser.newContext({
    viewport: { width, height: 900 }, deviceScaleFactor,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const query = new URLSearchParams({ renderer, fault, scroll: scroll ? '1' : '0' });
    await page.goto(`${base}/?${query}`);
    await page.evaluate(async () => { await window.browserE2EFixture.ready; });
    await settled(page);
    const baselineEnvironment = persistBaseline
      ? `browser-consumer:${process.platform}:${process.arch}:${engine.browser}:${engine.version}:${renderer}:${width}x900@${deviceScaleFactor}:fixture-v1`
      : undefined;
    const result = await scenario(
      page, targets(page, renderer), join(engine.output, name), scroll, baselineEnvironment,
    );
    deepStrictEqual(errors, [], `${name}: page errors`);
    if (fault === 'none') {
      deepStrictEqual(result.findings, [], `${name}: expected all public assertions to pass`);
      strictEqual(result.state.accepted, 2, `${name}: both real clicks must activate the application`);
      strictEqual(result.state.paintedAccepted, 2, `${name}: activation must reach the rendered UI`);
    } else {
      const expected = requiredFailure[fault];
      ok(result.findings.some((finding) => finding.step === expected.step && finding.code === expected.code),
        `${name}: expected ${expected.step}/${expected.code}, got ${JSON.stringify(result.findings)}`);
      // Healthy preconditions prevent an unrelated initial layout defect from
      // making a broken interaction look like a successful negative control.
      deepStrictEqual(result.findings.filter((finding) =>
        finding.step.startsWith('initial-') || finding.step === 'stable-pixels' || finding.step === 'scroll-pixels'),
      [], `${name}: fault must leave the initial UI valid`);
      if (fault === 'stale-paint') {
        strictEqual(result.state.accepted, 2, 'The logical app must advance while painting is stale.');
        strictEqual(result.state.paintedAccepted, 0, 'The pixel assertion must detect the stale render.');
      }
      if (fault === 'missing-handler' || fault === 'overlay') {
        strictEqual(result.state.accepted, 0, 'Fault must prevent real activation.');
      }
    }
    engine.cases.push({
      browser: engine.browser, name, renderer, fault,
      initialCaptureAttempts: result.initialCaptureAttempts,
      rejected: result.findings.length > 0, findings: result.findings,
    });
    if (persistBaseline) engine.baselineRoundTrips += 1;
  } finally {
    await context.close();
  }
}

async function runEngine(browserType) {
  const browserName = browserType.name();
  const channel = browserName === 'chromium' ? process.env.SLICEWRIGHT_CHROME_CHANNEL : undefined;
  let browser;
  try {
    browser = await browserType.launch(channel === undefined ? {} : { channel });
  } catch (cause) {
    throw new Error(
      `${browserName}: browser launch failed. Install the locked browsers with ` +
      '`pnpm exec playwright install chromium firefox webkit`.' +
      (channel === undefined ? '' : ' Install the configured Chrome channel or unset SLICEWRIGHT_CHROME_CHANNEL to use bundled Chromium.'),
      { cause },
    );
  }
  const engine = {
    browser: browserName,
    version: browser.version(),
    cases: [],
    keyboardCases: [],
    htmlReport: false,
    regionCases: [],
    captureProbes: 0,
    baselineRoundTrips: 0,
    output: join(output, browserName),
  };
  try {
    for (const renderer of ['dom', 'canvas']) {
      for (const fault of ['none', 'order', 'paint', 'duplicate']) {
        const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
        try {
          engine.keyboardCases.push(await runKeyboardScenario(await context.newPage(), renderer, fault,
            join(engine.output, `keyboard-${renderer}-${fault}`)));
        } finally { await context.close(); }
      }
    }
    for (const renderer of ['dom', 'canvas']) {
      const context = await browser.newContext({ viewport: { width:640,height:480 }, deviceScaleFactor:2 });
      try { engine.regionCases.push(await verifyPixelRegions(await context.newPage(), renderer, join(engine.output, `regions-${renderer}`))); }
      finally { await context.close(); }
    }
    engine.htmlReport = await verifyHtmlReport(browser, join(engine.output, 'html-report'));
    for (const position of ['fixed', 'sticky']) {
      await checkPositionedCapture(browser, engine.output, position);
      engine.captureProbes += 1;
    }
    const configurations = [
      { width: 320, deviceScaleFactor: 1, scroll: false },
      { width: 320, deviceScaleFactor: 2, scroll: true },
      { width: 960, deviceScaleFactor: 1, scroll: true },
      { width: 960, deviceScaleFactor: 2, scroll: false },
    ];
    for (const renderer of ['dom', 'canvas']) {
      for (const configuration of configurations) {
        await runCase(browser, engine, renderer, configuration, 'none', configuration === configurations[0]);
      }
      for (const fault of Object.keys(requiredFailure)) {
        await runCase(browser, engine, renderer, { width: 960, deviceScaleFactor: 1, scroll: false }, fault);
      }
    }
    const report = {
      ...engine,
      passed: engine.cases.filter((entry) => entry.fault === 'none').length,
      negativeControls: engine.cases.filter((entry) => entry.fault !== 'none' && entry.rejected).length,
    };
    await writeFile(join(engine.output, 'consumer-report.json'), `${JSON.stringify(report, null, 2)}\n`);
    return report;
  } catch (cause) {
    throw new Error(`${browserName} ${engine.version}: consumer verification failed. Artifacts: ${engine.output}`, { cause });
  } finally {
    await browser.close();
  }
}

try {
  const baselinePolicyControls = await verifyFreshBaselineControls(join(output, 'baseline-policy-controls'));
  const browserTypes = [chromium, firefox, webkit];
  const engines = [];
  if (process.env.SLICEWRIGHT_PARALLEL_BROWSERS === '1') {
    // Each engine owns its output directory. Keep the fixture server alive
    // until every engine has finished, including when one of them fails.
    const results = await Promise.allSettled(browserTypes.map(runEngine));
    const errors = [];
    for (const result of results) {
      if (result.status === 'fulfilled') engines.push(result.value);
      else errors.push(result.reason);
    }
    if (errors.length > 0) throw new AggregateError(errors, 'Packed browser verification failed.');
  } else {
    for (const browserType of browserTypes) engines.push(await runEngine(browserType));
  }
  const report = {
    engines,
    baselinePolicyControls,
    cases: engines.flatMap((engine) => engine.cases),
    passed: engines.reduce((total, engine) => total + engine.passed, 0),
    negativeControls: engines.reduce((total, engine) => total + engine.negativeControls, 0),
    captureProbes: engines.reduce((total, engine) => total + engine.captureProbes, 0),
    baselineRoundTrips: engines.reduce((total, engine) => total + engine.baselineRoundTrips, 0),
    output,
  };
  await writeFile(join(output, 'consumer-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report)}\n`);
} finally {
  await new Promise((done) => server.close(done));
}
