import { deepStrictEqual, ok, rejects, strictEqual } from 'node:assert/strict';
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { cli } from 'gunshi';

import { cliOptions, flagAliases, main, subCommands } from '../src/cli.js';
import { decodePng, encodePng } from '../src/png.js';
import { layoutFromInsets } from '../src/layout.js';
import { cropRaster } from '../src/raster.js';
import type { PhaserJsonHashAtlas } from '../src/phaser.js';
import { panel } from './fixtures.js';
import {
  describeCommands,
  type CatalogOption,
  type CommandCatalog,
} from '../src/command-catalog.js';

/** Runs the CLI in this process and returns what it printed on stdout. */
async function stdoutOf(argv: readonly string[]): Promise<string> {
  const write = process.stdout.write;
  let text = '';
  process.stdout.write = ((chunk: string | Uint8Array): boolean => {
    text += String(chunk);
    return true;
  }) as typeof process.stdout.write;
  try {
    await cli([...argv], main, cliOptions);
  } finally {
    process.stdout.write = write;
  }
  return text;
}

/**
 * @evidence docs/spec.md#command-catalog Checks every command and every argument of the definitions against the printed catalog: type, required, default, choices, negatable, short form, second names, exit codes, and examples, and that an unknown name is refused with a suggestion.
 * @evidenceReview docs/spec.md#command-catalog #01e13b8 Reread the section after complete joined the catalog with its script output note, checked this host against it, and ran pnpm test green.
 */
export async function catalogMatchesDefinitions(): Promise<void> {
  // slicewright commands describes every definition as it is
  {
    const catalog = JSON.parse(await stdoutOf(['commands'])) as CommandCatalog;
    strictEqual(catalog.name, 'slicewright');
    strictEqual(catalog.version, cliOptions.version);
    deepStrictEqual(Object.keys(catalog.exitCodes), ['0', '1', '2']);
    deepStrictEqual(
      catalog.commands.map((command) => command.name),
      [...Object.keys(subCommands), 'complete'],
    );
    // complete, run by the completion plugin, is described too: a script, not JSON.
    const complete = catalog.commands.find((command) => command.name === 'complete');
    strictEqual(complete?.usage, 'slicewright complete <shell>');
    deepStrictEqual(complete.exitCodes, [0, 2]);
    deepStrictEqual(complete.options, []);
    ok(complete.description.includes('not JSON'), complete.description);
    ok(catalog.output.includes('complete prints a shell completion script'), catalog.output);
    strictEqual(
      (JSON.parse(await stdoutOf(['commands', 'complete'])) as CommandCatalog).commands[0]?.name,
      'complete',
    );
    for (const [name, command] of Object.entries(subCommands)) {
      const described = catalog.commands.find((entry) => entry.name === name);
      ok(described, name);
      strictEqual(described.description, command.description);
      ok(described.usage.startsWith(`slicewright ${name}`), described.usage);
      ok(described.exitCodes.includes(0) && described.exitCodes.includes(2), name);
      for (const line of described.examples) {
        ok(line.startsWith(`slicewright ${name}`), `${name} example: ${line}`);
      }
      const args = Object.entries(command.args ?? {}) as [string, Record<string, unknown>][];
      deepStrictEqual(
        described.arguments.map((arg) => [arg.name, arg.required, arg.multiple]),
        args
          .filter(([, arg]) => arg['type'] === 'positional')
          .map(([key, arg]) => [
            key,
            arg['multiple'] === true
              ? arg['required'] === true
              : arg['required'] !== false && arg['default'] === undefined,
            arg['multiple'] === true,
          ]),
        name,
      );
      const options = args.filter(([, arg]) => arg['type'] !== 'positional');
      deepStrictEqual(
        described.options.map((option) => option.key),
        options.map(([key]) => key),
        name,
      );
      for (const [key, arg] of options) {
        const option: CatalogOption | undefined = described.options.find(
          (entry) => entry.key === key,
        );
        ok(option, `${name} --${key}`);
        strictEqual(option.name, `--${key}`);
        strictEqual(option.type, arg['type']);
        strictEqual(
          option.required,
          arg['required'] === true || (name === 'prompt' && (key === 'kind' || key === 'style')),
          `${name} --${key} required`,
        );
        deepStrictEqual(option.default, arg['default'] ?? null, `${name} --${key} default`);
        deepStrictEqual(option.choices, arg['choices'] ?? null, `${name} --${key} choices`);
        strictEqual(option.description, arg['description'] ?? '');
        strictEqual(option.negatable, arg['negatable'] === true);
        strictEqual(option.short, arg['short'] === undefined ? null : `-${String(arg['short'])}`);
      }
    }
    const exiting = catalog.commands.filter((command) => command.exitCodes.includes(1));
    deepStrictEqual(exiting.map((command) => command.name).sort(), [
      'atlas',
      'browser-report',
      'build',
      'compare',
      'export',
      'frame',
      'inspect',
      'normalize',
      'pack',
    ]);
    const normalize = catalog.commands.find((command) => command.name === 'normalize');
    strictEqual(normalize?.options.find((option) => option.key === 'crop')?.negatable, true);
  }

  // second flag names point at flags the command defines
  {
    const catalog = describeCommands({
      name: 'slicewright',
      version: '0',
      description: '',
      commands: subCommands,
      exits: {},
      aliases: flagAliases,
    });
    for (const [name, aliases] of Object.entries(flagAliases)) {
      const described = catalog.commands.find((command) => command.name === name);
      ok(described, name);
      for (const [alias, target] of Object.entries(aliases)) {
        const second: CatalogOption | undefined = described.options.find(
          (option) => option.key === alias,
        );
        const first: CatalogOption | undefined = described.options.find(
          (option) => option.key === target,
        );
        strictEqual(second?.aliasOf, `--${target}`, `${name} --${alias}`);
        ok(first?.aliases.includes(`--${alias}`), `${name} --${target}`);
        strictEqual(first?.aliasOf, null);
      }
    }
  }

  // slicewright commands <name> describes one command and refuses unknown names
  {
    const one = JSON.parse(await stdoutOf(['commands', 'key'])) as CommandCatalog;
    deepStrictEqual(
      one.commands.map((command) => command.name),
      ['key'],
    );
    deepStrictEqual(one.commands[0]?.examples, [
      'slicewright key generated.png --out keyed.png',
      'slicewright key generated.png --out keyed.png --key magenta',
    ]);
    deepStrictEqual(
      one.commands[0]?.arguments.map((arg) => [arg.name, arg.required]),
      [['input', true]],
    );
    await rejects(
      stdoutOf(['commands', 'inspct']),
      /Unknown command "inspct"\. Did you mean inspect\?/,
    );
  }
}
/**
 * @evidence docs/spec.md#preview-sheet Exercises both command entry points on the generated enamel panel and checks target selection, geometry, and invalid requests.
 * @evidenceReview docs/spec.md#preview-sheet #7768c1d Checked the target mismatch on the enamel panel and one reported omission when the clean sheet requests diagnostics twice.
 * @evidence docs/spec.md#atlas-packing Verifies a JSON output name fails before any companion files are written.
 * @evidenceReview docs/spec.md#atlas-packing #6a7c888 Checked the default texture name case and the list of files after rejection.
 * @evidence docs/spec.md#error-messages Suggests the closest --cells name when a cell looks like a typo.
 * @evidenceReview docs/spec.md#error-messages #8f0121f Checked that --cells targe suggests target and that a far typo is not guessed.
 */
export async function checksGeneratedPanelCommands(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-display-'));
  const previous = process.exitCode;
  const input = 'examples/real/enamel-ring.png';
  try {
    const jsonOut = join(dir, 'all.JsOn');
    for (const path of [jsonOut, jsonOut + '/.']) {
      await rejects(stdoutOf(['pack', input, '--out', path, '--css']), /all\.png.*companion JSON/);
    }
    deepStrictEqual(readdirSync(dir), []);
    await rejects(
      stdoutOf(['preview', input, '--out', join(dir, 'sheet.png'), '--cells', 'target']),
      /--target-size/,
    );
    await rejects(
      stdoutOf(['preview', input, '--out', join(dir, 'typo.png'), '--cells', 'targe']),
      /--cells takes guides, source, min, wide, tall, double, target, diagnostics; got targe\. Did you mean target\?/,
    );
    await rejects(
      stdoutOf(['preview', input, '--out', join(dir, 'unknown.png'), '--cells', 'zzzzzz']),
      (error: Error) => /got zzzzzz/.test(error.message) && !/Did you mean/.test(error.message),
    );
    const args = [input, '--target-size', '200x148'];
    const inspected = JSON.parse(await stdoutOf(['inspect', ...args]));
    strictEqual(process.exitCode, 1);
    strictEqual(inspected.ok, false);
    const expected = {
      requested: { width: 200, height: 148 },
      rendered: { width: 319, height: 319 },
      fits: false,
    };
    deepStrictEqual(inspected.targetSize, expected);
    const mismatch = inspected.findings.find(
      (finding: { code: string }) => finding.code === 'size.target-mismatch',
    );
    deepStrictEqual(mismatch.details, {
      requested: expected.requested,
      rendered: expected.rendered,
      minSize: expected.rendered,
    });
    ok(mismatch.message.includes('Minimum display size is 319x319.'));
    const alpha = inspected.findings.find(
      (finding: { code: string }) => finding.code === 'alpha.interior',
    );
    strictEqual(alpha.details.area, 'band');
    strictEqual(alpha.details.partial, 37467);
    const out = join(dir, 'sheet.png');
    process.exitCode = 0;
    const preview = JSON.parse(
      await stdoutOf(['preview', ...args, '--out', out, '--cells', 'target,diagnostics']),
    );
    strictEqual(process.exitCode, 0);
    strictEqual(preview.ok, false);
    deepStrictEqual(preview.targetSize, expected);
    deepStrictEqual(
      preview.cells.map((cell: { label: string; width: number; height: number }) => [
        cell.label,
        cell.width,
        cell.height,
      ]),
      [
        ['target', 319, 319],
        ['diagnostics', 320, 320],
      ],
    );
    deepStrictEqual(preview.diagnostics, [{ code: 'alpha.interior', kind: 'pixel', count: 37467 }]);
    ok(existsSync(out));
    for (const invalid of ['160', '-1x10', '1.5x2', '2x', '9007199254740992x1']) {
      await rejects(
        stdoutOf(['inspect', input, '--target-size=' + invalid]),
        /--target-size takes/,
      );
    }
    const clean = join(dir, 'panel.png');
    writeFileSync(clean, encodePng(panel(40, 30)));
    const cleanSheet = join(dir, 'clean-diag.png');
    process.exitCode = 0;
    const omitted = JSON.parse(
      await stdoutOf(['preview', clean, '--cells', 'diagnostics,diagnostics', '--out', cleanSheet]),
    );
    strictEqual(process.exitCode, 0);
    ok(existsSync(cleanSheet));
    ok(!omitted.cells.some((cell: { label: string }) => cell.label === 'diagnostics'));
    ok(omitted.cells.length > 0);
    deepStrictEqual(omitted.omitted, [
      { label: 'diagnostics', reason: 'no finding marks a place in this image' },
    ]);
  } finally {
    process.exitCode = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * @evidence docs/spec.md#atlas-frame-previews Verifies the CLI's sheet against an independently cropped real hover frame and checks selection, geometry and input protection.
 * @evidenceReview docs/spec.md#atlas-frame-previews #683bd26 Checked the real hover frame's pixels and the quoted available names in the missing-frame error.
 */
export async function previewsAtlasFrames(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-frame-preview-'));
  const previous = process.exitCode;
  try {
    const atlas = resolve('examples/phaser-states/assets/buttons.json');
    const texture = resolve('examples/phaser-states/assets/buttons.png');
    const stored = JSON.parse(readFileSync(atlas, 'utf8')) as PhaserJsonHashAtlas;
    const hover = stored.frames['btn-hover'];
    ok(hover !== undefined);
    const out = join(dir, 'hover.png');
    const cells = ['--cells', 'source,target,diagnostics', '--target-size', '120x48'];
    process.exitCode = 0;
    const preview = JSON.parse(
      await stdoutOf(['preview', atlas, '--frame', 'btn-hover', '--out', out, ...cells]),
    );
    strictEqual(process.exitCode, 0);
    strictEqual(preview.ok, false);
    strictEqual(preview.atlas, atlas);
    strictEqual(preview.image, texture);
    strictEqual(preview.frame, 'btn-hover');
    deepStrictEqual(preview.contentPadding, hover.slicewright?.contentPadding);
    const pairs = preview.findings.filter((item: { code: string }) => item.code.endsWith('.nonuniform'))
      .map((item: { code: string; details: { pair: number[] } }) => [item.code, item.details.pair]);
    deepStrictEqual(pairs, [
      ['stretch.x.nonuniform', [20, 21]],
      ['stretch.y.nonuniform', [20, 21]],
    ]);
    deepStrictEqual(
      preview.cells.map((cell: { width: number; height: number }) => [cell.width, cell.height]),
      [
        [224, 49],
        [120, 48],
        [224, 49],
      ],
    );

    // Independent PNG path using the fixture's stored coordinates and borders.
    const png = join(dir, 'cut.png');
    writeFileSync(
      png,
      encodePng(
        cropRaster(decodePng(readFileSync(texture)), { x: 1, y: 54, width: 224, height: 49 }),
      ),
    );
    const expected = join(dir, 'expected.png');
    await stdoutOf([
      'preview',
      png,
      '--borders',
      '20,20,183,10',
      '--padding',
      '10',
      '--out',
      expected,
      ...cells,
    ]);
    deepStrictEqual(readFileSync(out), readFileSync(expected));

    const array = join(dir, 'array.json');
    const select = (frame: string, ...extra: string[]) =>
      stdoutOf(['preview', array, '--frame', frame, '--out', out, '--image', texture, ...extra]);
    const plain = { filename: 'tail', frame: { x: 1, y: 54, w: 12, h: 7 } };
    writeFileSync(array, JSON.stringify({ frames: [{ ...hover, filename: 'hover' }, plain] }));
    await select('hover', ...cells);
    deepStrictEqual(readFileSync(out), readFileSync(expected));
    const fixed = JSON.parse(await select('tail', '--target-size', '100x20', '--cells', 'target'));
    strictEqual(fixed.mode, 'fixed');
    deepStrictEqual(fixed.targetSize.rendered, { width: 12, height: 7 });
    strictEqual(fixed.targetSize.fits, false);
    const vertical = {
      ...plain,
      filename: 'meter',
      scale9Borders: { x: 0, y: 2, w: 12, h: 3 },
      slicewright: { shape: 'three-vertical', tile: { x: false, y: true } },
    };
    writeFileSync(array, JSON.stringify({ frames: [plain, vertical] }));
    const meter = JSON.parse(await select('meter', '--target-size', '60x20', '--cells', 'target'));
    strictEqual(meter.mode, 'three-vertical');
    deepStrictEqual(meter.tile, { x: false, y: true });
    deepStrictEqual(meter.targetSize.rendered, { width: 12, height: 20 });
    const layout = join(dir, 'layout.json');
    writeFileSync(
      layout,
      JSON.stringify(layoutFromInsets({ left: 2, right: 2, top: 1, bottom: 1 }, 12, 7)),
    );
    const custom = JSON.parse(
      await select('meter', '--layout', layout, '--cells', 'target', '--target-size', '60x20'),
    );
    strictEqual(custom.mode, 'nine');
    strictEqual(custom.targetSize.fits, true);
    await rejects(
      stdoutOf([
        'preview',
        array,
        '--image',
        texture,
        '--frame',
        'meter',
        '--layout',
        layout,
        '--out',
        layout,
      ]),
      /would overwrite/,
    );
    const lastSheet = readFileSync(out);
    await rejects(
      select('HOVER'),
      /Frame "HOVER" is not in the atlas\. Available: "tail", "meter"\./,
    );
    for (const [change, reason] of [
      [{ rotated: true }, /rotated/],
      [{ trimmed: true }, /trimmed/],
      [{ frame: { x: 500, y: 0, w: 12, h: 7 } }, /outside/],
      [{ frame: { x: 0, y: 0, w: 0, h: 7 } }, /whole-pixel/],
      [{ scale9Borders: { x: 0, y: 1, w: 12.5, h: 5 } }, /scale9Borders/],
    ] as const) {
      writeFileSync(array, JSON.stringify({ frames: [{ ...plain, ...change }] }));
      await rejects(select('tail'), reason);
    }
    writeFileSync(array, JSON.stringify({ frames: [plain, plain] }));
    await rejects(select('tail'), /more than once/);
    deepStrictEqual(readFileSync(out), lastSheet);
    writeFileSync(
      array,
      JSON.stringify({
        frames: [{ ...plain, frame: { ...plain.frame, y: 0 } }],
        meta: { image: 'cut.png' },
      }),
    );
    await rejects(stdoutOf(['preview', array, '--out', out]), /--frame/);
    await rejects(stdoutOf(['preview', png, '--frame', 'tail', '--out', out]), /atlas JSON/);
    // Existing PNG inputs are identified by their bytes, even under an unusual suffix.
    const pngWithJsonSuffix = join(dir, 'image.json');
    writeFileSync(pngWithJsonSuffix, readFileSync(png));
    const bySignature = JSON.parse(
      await stdoutOf(['preview', pngWithJsonSuffix, '--out', out, '--cells', 'source']),
    );
    strictEqual(bySignature.cells[0].width, 224);
    const atlasWithPngSuffix = join(dir, 'metadata.png');
    writeFileSync(atlasWithPngSuffix, readFileSync(array));
    const selected = JSON.parse(
      await stdoutOf(['preview', atlasWithPngSuffix, '--frame', 'tail', '--out', out, '--cells', 'source']),
    );
    strictEqual(selected.cells[0].width, 12);
    const alias = join(dir, 'alias.png');
    linkSync(png, alias);
    for (const protectedFile of [array, png, alias]) {
      await rejects(
        stdoutOf(['preview', array, '--frame', 'tail', '--out', protectedFile]),
        /would overwrite/,
      );
    }
  } finally {
    process.exitCode = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

void test('preview selects one Phaser atlas frame', previewsAtlasFrames);
void test('command catalog', catalogMatchesDefinitions);
void test('generated panel CLI and pack output names', checksGeneratedPanelCommands);
