import { deepStrictEqual, ok, rejects, strictEqual } from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { cli } from 'gunshi';

import { cliOptions, flagAliases, main, subCommands } from '../src/cli.js';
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
 * @evidenceReview docs/spec.md#preview-sheet #a69a6c3 Compared the reports and the preview cell with the panel's independently measured 319-pixel minimum.
 * @evidence docs/spec.md#atlas-packing Verifies a JSON output name fails before any companion files are written.
 * @evidenceReview docs/spec.md#atlas-packing #6a7c888 Checked the default texture name case and the list of files after rejection.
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
  } finally {
    process.exitCode = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

void test('command catalog', catalogMatchesDefinitions);
void test('generated panel CLI and pack output names', checksGeneratedPanelCommands);
