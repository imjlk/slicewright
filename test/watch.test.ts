import { ok, strictEqual } from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs, {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { layoutFromInsets } from '../src/layout.js';
import { encodePng } from '../src/png.js';
import { watchRuns } from '../src/watch.js';
import { panel, setPixel } from './fixtures.js';

async function until(check: () => boolean, timeout = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) {
      throw new Error('Timed out waiting for a watched run.');
    }
    await new Promise((done) => setTimeout(done, 50));
  }
}

/**
 * @evidence docs/spec.md#watching Runs again on a change, keeps watching after a throw, prints the label with the error, and ends with the last run's status.
 * @evidenceReview docs/spec.md#watching #cf9d716 Checked the single-input assertions for file changes, continued watching after an error, and the last run's exit status.
 */
export async function watchesInputs(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-watch-'));
  const input = join(dir, 'art.txt');
  writeFileSync(input, 'ok');
  const lines: unknown[] = [];
  const controller = new AbortController();
  try {
    const done = watchRuns(
      [input],
      { image: input },
      (record) => {
        record([input]);
        const text = readFileSync(input, 'utf8');
        if (text === 'throw') {
          throw new Error('bad input');
        }
        return { status: text === 'ok' ? 'ok' : 'failed', value: { text } };
      },
      (value) => lines.push(value),
      controller.signal,
    );
    strictEqual(lines.length, 1);
    // A save can produce an extra successful run before the next input change.
    writeFileSync(input, 'ok');
    await until(() => lines.length >= 2);
    const beforeThrow = lines.length;
    writeFileSync(input, 'throw');
    let errorIndex = -1;
    await until(() => {
      errorIndex = lines.findIndex(
        (value, index) =>
          index >= beforeThrow && (value as { error?: string }).error === 'bad input',
      );
      return errorIndex !== -1;
    });
    const errored = lines[errorIndex] as { image?: string; ok?: boolean; error?: string };
    strictEqual(errored.image, input);
    strictEqual(errored.ok, false);
    strictEqual(errored.error, 'bad input');
    writeFileSync(input, 'nope');
    await until(() => (lines.at(-1) as { text?: string }).text === 'nope');
    controller.abort();
    strictEqual(await done, 'failed');
    ok(lines.length >= 4);
  } finally {
    controller.abort();
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A run that aborts from inside still ends the watch with that run's status.
 */
export async function abortsFromRun(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-watch-abort-'));
  const input = join(dir, 'art.txt');
  writeFileSync(input, 'ok');
  const controller = new AbortController();
  let runs = 0;
  try {
    const done = watchRuns(
      [input],
      {},
      (record) => {
        record([input]);
        runs += 1;
        if (runs === 1) {
          return { status: 'ok', value: {} };
        }
        controller.abort();
        return { status: 'failed', value: {} };
      },
      () => undefined,
      controller.signal,
    );
    writeFileSync(input, 'changed');
    strictEqual(await done, 'failed');
  } finally {
    controller.abort();
    rmSync(dir, { recursive: true, force: true });
  }
}

void test('watching', watchesInputs);
void test('watch aborted from a run', abortsFromRun);

void test('watch retains an atlas change made while resolving its texture', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-watch-discovery-'));
  const atlas = join(dir, 'atlas.json');
  const stop = new AbortController();
  writeFileSync(atlas, 'first.png');
  const lines: string[] = [];
  const done = watchRuns(
    [atlas],
    { atlas },
    (record) => {
      const texture = readFileSync(atlas, 'utf8');
      if (texture === 'first.png') {
        writeFileSync(atlas, 'second.png');
      }
      record([atlas, join(dir, texture)]);
      return { status: 'ok', value: texture };
    },
    (value) => lines.push(String(value)),
    stop.signal,
  );
  try {
    await until(() => lines.includes('second.png'));
  } finally {
    stop.abort();
    await done;
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * @evidence docs/spec.md#watching Exercises both CLI commands while only the layout is created, replaced, broken, and repaired, and checks the rendered preview changes.
 * @evidenceReview docs/spec.md#watching #cf9d716 Checked that the CLI cases edit a separate layout directory, assert the reported insets, and compare the preview PNG before and after an atomic save.
 */
export async function watchesLayout(command: 'inspect' | 'preview'): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), `slicewright-${command}-watch-`));
  const image = join(dir, 'panel.png');
  const layoutDir = join(dir, 'layouts');
  const layout = join(layoutDir, 'panel.json');
  const sheet = join(dir, 'sheet.png');
  const raster = panel(40, 30);
  const insets = { left: 6, right: 6, top: 6, bottom: 6 };
  const initial = layoutFromInsets(insets, raster.width, raster.height);
  const edited = layoutFromInsets({ ...insets, left: 8 }, raster.width, raster.height);
  writeFileSync(image, encodePng(raster));

  const args = [command, image, '--watch', '--layout', layout, '--target-size', '12x30'];
  if (command === 'preview') {
    args.push('--out', sheet, '--cells', 'guides,target');
  }
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const child = spawn(process.execPath, [cli, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  const output = createInterface({ input: child.stdout });
  let lastLine = '{}';
  output.on('line', (line) => {
    lastLine = line;
  });
  const report = () => JSON.parse(lastLine) as {
    error?: string;
    insets?: { left: number };
    targetSize?: { rendered: { width: number }; fits: boolean };
  };
  try {
    await until(
      () => report().error?.includes(`--layout ${layout} does not exist`) === true,
      20_000,
    );
    mkdirSync(layoutDir);
    writeFileSync(layout, JSON.stringify(initial));
    await until(() => report().insets?.left === 6);
    strictEqual(report().targetSize?.fits, true);
    const firstSheet = command === 'preview' ? readFileSync(sheet) : undefined;

    // Editors may save by replacing the file. A saved report is also a valid layout input.
    writeFileSync(`${layout}.tmp`, JSON.stringify({ layout: edited }));
    renameSync(`${layout}.tmp`, layout);
    await until(() => report().insets?.left === 8);
    strictEqual(report().targetSize?.fits, false);
    strictEqual(report().targetSize?.rendered.width, 14);
    if (firstSheet !== undefined) {
      ok(!firstSheet.equals(readFileSync(sheet)), 'The preview PNG must show the edited guides.');
    }

    writeFileSync(layout, '{');
    await until(() => report().error?.includes(`--layout ${layout} is not valid JSON`) === true);
    writeFileSync(layout, JSON.stringify(initial));
    await until(() => report().insets?.left === 6);
  } finally {
    child.kill();
    await closed;
    output.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

void test('inspect watches its layout JSON', () => watchesLayout('inspect'));
void test('preview watches its layout JSON', () => watchesLayout('preview'));

void test('preview watches the selected atlas texture across metadata edits', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-frame-watch-'));
  const atlas = join(dir, 'buttons.json');
  const sheet = join(dir, 'preview.png');
  const original = join(dir, 'first.png');
  const replacement = join(dir, 'second.png');
  const save = (texture: string, x: number) =>
    writeFileSync(
      atlas,
      JSON.stringify({
        meta: { image: texture },
        frames: { hover: { frame: { x, y: 0, w: 30, h: 20 } } },
      }),
    );
  const raster = panel(40, 30);
  writeFileSync(original, encodePng(raster));
  save('first.png', 0);
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const child = spawn(
    process.execPath,
    [cli, 'preview', atlas, '--frame', 'hover', '--cells', 'source', '--out', sheet, '--watch'],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const closed = once(child, 'close');
  const output = createInterface({ input: child.stdout });
  let report: { image?: string; error?: string } = {};
  let runs = 0;
  output.on('line', (line) => {
    report = JSON.parse(line);
    runs += 1;
  });
  try {
    await until(() => report.image === original, 20_000);
    const first = readFileSync(sheet);
    setPixel(raster, 0, 0, [255, 0, 255, 255]);
    writeFileSync(original, encodePng(raster));
    await until(() => runs >= 2 && !first.equals(readFileSync(sheet)));
    const edited = readFileSync(sheet);
    save('second.png', 5);
    await until(() => report.error?.includes('second.png') === true);
    writeFileSync(replacement, encodePng(raster));
    await until(() => report.image === replacement);
    ok(!edited.equals(readFileSync(sheet)));
    const cropped = readFileSync(sheet);
    setPixel(raster, 5, 0, [0, 255, 0, 255]);
    writeFileSync(replacement, encodePng(raster));
    await until(() => !cropped.equals(readFileSync(sheet)));
  } finally {
    child.kill();
    await closed;
    output.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * @evidence docs/spec.md#watching Suppresses all native notifications and checks startup saves, preserved-time replacements, idle behavior, error recovery and abort cleanup through metadata polling.
 * @evidenceReview docs/spec.md#watching #cf9d716 Reviewed the fallback checks for immediate saves, preserved timestamps, idle inputs, recovery after a failed read, and abort cleanup with native events suppressed.
 */
export async function recoversLostWatchEvents(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-watch-fallback-'));
  const input = join(dir, 'input.txt');
  writeFileSync(input, 'first');
  const controller = new AbortController();
  const lines: unknown[] = [];
  const nativeWatch = fs.watch;
  // Close native handles immediately to exercise the fallback on every OS.
  // Restore the built-in bindings in finally; node:test runs these tests serially.
  const suppressed = mock.method(fs, 'watch', (...args: Parameters<typeof fs.watch>) => {
    const watcher = nativeWatch(...args);
    watcher.close();
    return watcher;
  });
  syncBuiltinESMExports();
  try {
    const done = watchRuns(
      [input],
      {},
      (record) => {
        record([input]);
        const text = readFileSync(input, 'utf8');
        if (text === 'throw') {
          throw new Error('fallback failure');
        }
        return { status: 'ok', value: text };
      },
      (value) => lines.push(value),
      controller.signal,
    );
    writeFileSync(input, 'first');
    utimesSync(input, 1_000_000, 1_000_000);
    await until(() => lines.length === 2);
    const preserved = statSync(input).mtime;
    const replacement = join(dir, 'replacement.txt');
    writeFileSync(replacement, 'other');
    utimesSync(replacement, preserved, preserved);
    renameSync(replacement, input);
    strictEqual(statSync(input).mtimeMs, preserved.getTime());
    await until(() => lines.at(-1) === 'other');
    const idleCount = lines.length;
    await new Promise((done) => setTimeout(done, 600));
    strictEqual(lines.length, idleCount, 'Idle inputs must not rebuild on every poll.');
    writeFileSync(input, 'throw');
    await until(() => (lines.at(-1) as { error?: string }).error === 'fallback failure');
    writeFileSync(input, 'final');
    await until(() => lines.at(-1) === 'final');
    controller.abort();
    strictEqual(await done, 'ok');
    const stoppedCount = lines.length;
    writeFileSync(input, 'after');
    await new Promise((done) => setTimeout(done, 600));
    strictEqual(lines.length, stoppedCount, 'An aborted watch must never rebuild.');
  } finally {
    controller.abort();
    suppressed.mock.restore();
    syncBuiltinESMExports();
    rmSync(dir, { recursive: true, force: true });
  }
}

void test('watch recovers lost native notifications', recoversLostWatchEvents);
