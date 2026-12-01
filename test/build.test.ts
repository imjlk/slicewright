import { deepStrictEqual, ok, strictEqual, throws } from 'node:assert/strict';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import {
  buildInputs,
  BuildManifestError,
  readBuildManifest,
  relativeBuildReport,
  runBuild,
  type BuildPieceReport,
} from '../src/build.js';
import { buildManifestSchema, buildManifestSchemaUrl, schemaAt } from '../src/manifest-schema.js';
import type { PhaserJsonHashAtlas } from '../src/phaser.js';
import { decodePng, encodePng } from '../src/png.js';
import { createRaster, cropRaster } from '../src/raster.js';
import { watchTargets } from '../src/watch.js';
import { fill, fillRect, panel, rim, sameRaster, shadedBar } from './fixtures.js';

/**
 * @evidence docs/spec.md#build-manifest Builds a dialog and a bar from a manifest into pieces, exports, and one packed atlas, skips packing when a piece fails, and refuses manifests the shape or the rules reject.
 * @evidenceReview docs/spec.md#build-manifest #d4565c8 Compared the default sliced manifest and its failure and path-collision assertions with the mixed-piece build contract.
 */
export function buildsManifests(): void {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-한글 경로-'));
  try {
    writeFileSync(join(dir, 'dialog-raw.png'), encodePng(panel(80, 60, 4)));
    writeFileSync(join(dir, 'bar.png'), encodePng(shadedBar(48, 12)));
    const manifest = readBuildManifest({
      out: 'out/ui.png',
      css: true,
      pieces: [
        { input: 'dialog-raw.png', name: 'dialog', width: 40, targets: ['css'] },
        { input: 'bar.png', mode: 'three' },
      ],
    });
    deepStrictEqual(buildInputs(manifest, join(dir, 'ui.build.json')), [
      join(dir, 'ui.build.json'),
      join(dir, 'dialog-raw.png'),
      join(dir, 'bar.png'),
    ]);

    const report = runBuild(manifest, dir, dir);
    strictEqual(report.ok, true);
    // Existing consumers can read slice geometry through the published report type.
    const slicedPieces: readonly BuildPieceReport[] = relativeBuildReport(report, dir).pieces;
    ok((slicedPieces[0]?.insets.left ?? 0) > 0);
    deepStrictEqual(
      report.pieces.map((piece) => [piece.name, piece.ok, piece.mode]),
      [
        ['dialog', true, 'nine'],
        ['bar', true, 'three'],
      ],
    );
    // The dialog was cropped, then resized to 40 px wide.
    deepStrictEqual(
      report.pieces[0]?.steps.map((step) => step.step),
      ['crop', 'resize'],
    );
    strictEqual(report.pieces[0]?.exports[0]?.target, 'css');
    for (const file of [
      'out/pieces/dialog.png',
      'out/pieces/dialog.json',
      'out/pieces/dialog.css',
      'out/pieces/bar.png',
      'out/pieces/bar.json',
      'out/ui.png',
      'out/ui.json',
      'out/ui.css',
    ]) {
      ok(existsSync(join(dir, file)), file);
    }
    deepStrictEqual(
      Object.keys(
        (JSON.parse(readFileSync(join(dir, 'out/ui.json'), 'utf8')) as { frames: object }).frames,
      ),
      ['dialog', 'bar'],
    );
    ok(report.pack?.usage.startsWith('this.load.atlas("ui", "out/ui.png", "out/ui.json");'));
    ok(report.files.includes(join(dir, 'out/ui.png')));

    // A piece whose given insets cut detail fails, and nothing is packed.
    const failing = runBuild(
      readBuildManifest({
        out: 'bad/ui.png',
        piecesDir: 'bad/parts',
        pieces: [{ input: 'dialog-raw.png', name: 'dialog', insets: '1' }],
      }),
      dir,
      dir,
    );
    strictEqual(failing.ok, false);
    strictEqual(failing.pack, null);
    ok(existsSync(join(dir, 'bad/parts/dialog.png')));
    ok(!existsSync(join(dir, 'bad/ui.png')));

    // A target's own files are planned too: a Godot .tres named like the pack image clashes.
    throws(
      () =>
        runBuild(
          readBuildManifest({
            out: 'tres/x.tres',
            piecesDir: 'tres',
            pieces: [{ input: 'bar.png', name: 'x', targets: ['godot'] }],
          }),
          dir,
          dir,
        ),
      BuildManifestError,
    );
    ok(!existsSync(join(dir, 'tres')));
    // Listing a target twice is still one file.
    const twice = runBuild(
      readBuildManifest({
        out: 'twice/ui.png',
        pieces: [{ input: 'bar.png', targets: ['godot', 'godot', 'unity'] }],
      }),
      dir,
      dir,
    );
    ok(twice.files.includes(join(dir, 'twice/pieces/bar.tres')));

    // A NUL in a name or path is refused before anything is written.
    throws(
      () => readBuildManifest({ out: 'ui.png', pieces: [{ input: 'bar.png', name: 'b\0' }] }),
      BuildManifestError,
    );
    throws(
      () => readBuildManifest({ out: 'u\0i.png', pieces: [{ input: 'bar.png' }] }),
      BuildManifestError,
    );

    // Both parsed manifests and direct builds reject the final image path
    // before name collisions or piece writes, including a trailing slash or dot.
    for (const [out, name] of [
      ['json-output/all.JsOn', 'all'],
      ['json-output/all.json/', 'bundle'],
      ['json-output/all.json/.', 'bundle'],
    ] as const) {
      const pieces = [{ input: 'bar.png' }];
      throws(() => readBuildManifest({ out, pieces }), /all\.png.*companion JSON/);
      throws(() => runBuild({ out, name, pieces }, dir, dir), /all\.png.*companion JSON/);
    }
    ok(!existsSync(join(dir, 'json-output')));

    // Without stylesheets, an image named like one is not a clash.
    const plain = runBuild(
      readBuildManifest({
        out: 'plain/z.css',
        name: 'z',
        css: false,
        pieces: [{ input: 'bar.png' }],
      }),
      dir,
      dir,
    );
    ok(plain.files.includes(join(dir, 'plain/z.css')));

    // Pieces normalized next to their sources would overwrite them.
    throws(
      () =>
        runBuild(
          readBuildManifest({ out: 'ui.png', piecesDir: '.', pieces: [{ input: 'bar.png' }] }),
          dir,
          dir,
        ),
      BuildManifestError,
    );

    // The manifest itself, and two outputs at one path, are refused too.
    throws(
      () =>
        runBuild(
          readBuildManifest({ out: 'ui.build.json', pieces: [{ input: 'bar.png' }] }),
          dir,
          dir,
          [join(dir, 'ui.build.json')],
        ),
      BuildManifestError,
    );
    throws(
      () =>
        runBuild(
          readBuildManifest({
            out: 'out/ui.png',
            piecesDir: 'out',
            pieces: [{ input: 'bar.png', name: 'ui' }],
          }),
          dir,
          dir,
        ),
      BuildManifestError,
    );

    // An output that would also have to be a directory is refused.
    throws(
      () =>
        runBuild(
          readBuildManifest({ out: 'parts', piecesDir: 'parts', pieces: [{ input: 'bar.png' }] }),
          dir,
          dir,
        ),
      BuildManifestError,
    );
    mkdirSync(join(dir, 'taken.png'));
    throws(
      () =>
        runBuild(readBuildManifest({ out: 'taken.png', pieces: [{ input: 'bar.png' }] }), dir, dir),
      BuildManifestError,
    );

    // A piece's stylesheet is planned too, so nothing is written before the refusal.
    throws(
      () =>
        runBuild(
          readBuildManifest({
            out: 'o/pack.png',
            piecesDir: 'parts',
            pieces: [{ input: 'bar.png', name: 'ui', targets: ['css'] }],
          }),
          dir,
          dir,
          [join(dir, 'parts/ui.css')],
        ),
      BuildManifestError,
    );
    ok(!existsSync(join(dir, 'parts/ui.png')));
    // A new file under a directory alias is the same file as under its target.
    // A Windows junction exercises this without requiring symlink privileges.
    mkdirSync(join(dir, 'real'));
    symlinkSync(
      join(dir, 'real'),
      join(dir, 'link'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    throws(
      () =>
        runBuild(
          readBuildManifest({
            out: 'real/ui.png',
            piecesDir: 'link',
            pieces: [{ input: 'bar.png', name: 'ui' }],
          }),
          dir,
          dir,
        ),
      BuildManifestError,
    );
    ok(!existsSync(join(dir, 'real/ui.png')));

    // An existing file where an output needs a directory is refused first.
    writeFileSync(join(dir, 'blocked'), 'not a directory');
    throws(
      () =>
        runBuild(
          readBuildManifest({
            out: 'blocked/ui.png',
            piecesDir: 'blocked-parts',
            pieces: [{ input: 'bar.png', name: 'ui' }],
          }),
          dir,
          dir,
        ),
      /needs .* to be a directory/,
    );
    ok(!existsSync(join(dir, 'blocked-parts')));
    // A hard link to an input is the same file under another real path.
    mkdirSync(join(dir, 'hard'));
    linkSync(join(dir, 'bar.png'), join(dir, 'hard/bar.png'));
    throws(
      () =>
        runBuild(
          readBuildManifest({
            out: 'hard-pack/ui.png',
            piecesDir: 'hard',
            pieces: [{ input: 'bar.png' }],
          }),
          dir,
          dir,
        ),
      /write over its input/,
    );
    ok(!existsSync(join(dir, 'hard-pack')));

    // Stylesheet collisions fail the pack and are reported with it. Both names
    // are valid Windows filenames but become the same CSS class.
    const clashing = runBuild(
      readBuildManifest({
        out: 'css/ui.png',
        css: true,
        pieces: [
          { input: 'dialog-raw.png', name: 'a#b', width: 40 },
          { input: 'dialog-raw.png', name: 'a@b', width: 40 },
        ],
      }),
      dir,
      dir,
    );
    strictEqual(clashing.ok, false);
    ok(clashing.pack?.cssFindings.some((finding) => finding.code === 'pack.css-class-collision'));

    // An editor's $schema key is allowed and ignored.
    strictEqual(
      readBuildManifest({ $schema: buildManifestSchemaUrl, out: 'ui.png', pieces: [{ input: 'a.png' }] })
        .pieces.length,
      1,
    );
    // Manifests the shape or the rules reject.
    throws(() => readBuildManifest({ out: 'ui.png', pieces: [] }));
    throws(() => readBuildManifest({ out: 'ui.png', pieces: [{ input: 'a.png', width: 0 }] }));
    throws(() => readBuildManifest({ out: 'ui.png', pieces: [{ input: 'a.png', extra: 1 }] }));
    for (const pieces of [
      [{ input: 'a.png' }, { input: 'other/A.png' }],
      [{ input: 'a.png', name: '../a' }],
      [{ input: 'a.png', scale: 2, width: 40 }],
      [{ input: 'a.png', regions: 'multi', insets: '6' }],
      [{ input: 'a.png', insets: '1,x' }],
      [{ input: 'a.png', targets: ['unity-ish'] }],
    ]) {
      throws(() => readBuildManifest({ out: 'ui.png', pieces }), BuildManifestError);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * @evidence docs/spec.md#build-manifest Builds the real speech bubble and tail together and checks their pixels, frame metadata, Phaser usage, and CSS.
 * @evidenceReview docs/spec.md#build-manifest #d4565c8 Compared the mixed build assertions with the committed reference atlas and the two source PNGs.
 */
export function buildsBubbleWithSpriteTail(): void {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-bubble-'));
  try {
    const body = resolve('examples/real/bubble.png');
    const tail = resolve('examples/real/bubble-tail.png');
    const manifest = readBuildManifest({
      out: 'bubble.png',
      css: true,
      pieces: [{ input: body }, { input: tail, kind: 'sprite', targets: ['phaser'] }],
    });
    const report = runBuild(manifest, dir, dir);
    ok(report.ok && report.pack !== null);
    deepStrictEqual(buildInputs(manifest, join(dir, 'build.json')), [
      join(dir, 'build.json'),
      body,
      tail,
    ]);
    const sprite = relativeBuildReport(report, dir).pieces[1];
    strictEqual(sprite?.kind, 'sprite');
    strictEqual(sprite.atlas, join('pieces', 'bubble-tail.json'));
    strictEqual(sprite.insets, undefined);
    deepStrictEqual(sprite.steps, []);
    deepStrictEqual(sprite.findings, []);
    const atlas = JSON.parse(readFileSync(join(dir, 'bubble.json'), 'utf8')) as PhaserJsonHashAtlas;
    deepStrictEqual(atlas, JSON.parse(readFileSync('examples/packed/bubble.json', 'utf8')));
    const image = decodePng(readFileSync(join(dir, 'bubble.png')));
    for (const [frameName, source] of [
      ['bubble', body],
      ['bubble-tail', tail],
    ] as const) {
      const frame = atlas.frames[frameName];
      ok(frame !== undefined);
      const { x, y, w, h } = frame.frame;
      ok(
        sameRaster(
          cropRaster(image, { x, y, width: w, height: h }),
          decodePng(readFileSync(source)),
        ),
      );
    }
    const single = JSON.parse(readFileSync(join(dir, sprite.atlas), 'utf8')) as PhaserJsonHashAtlas;
    ok(single.frames['bubble-tail'] !== undefined);
    strictEqual(single.frames['bubble-tail'].scale9Borders, undefined);
    strictEqual(single.frames['bubble-tail'].slicewright, undefined);
    ok(report.pack.usage.includes('this.add.nineslice(x, y, "bubble", "bubble", width, height);'));
    ok(report.pack.usage.includes('this.add.image(x, y, "bubble", "bubble-tail");'));
    const css = readFileSync(join(dir, 'bubble.css'), 'utf8');
    ok(css.includes('.bubble {'));
    ok(!css.includes('.bubble-tail'));
    ok(report.pack.cssFindings.some((finding) => finding.code === 'pack.css-skipped'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Sprite-only builds preserve transparent canvas pixels and honor explicit pixel transforms. */
function preparesBuildSprites(): void {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-sprites-'));
  try {
    const raster = createRaster(3, 3);
    raster.data.set([13, 27, 41, 0], 0);
    raster.data.set([77, 88, 99, 255], 16);
    writeFileSync(join(dir, 'mark.png'), encodePng(raster));
    const manifest = readBuildManifest({
      out: 'marks.png',
      css: true,
      pieces: [
        { kind: 'sprite', input: 'mark.png', name: 'canvas' },
        {
          kind: 'sprite',
          input: 'mark.png',
          name: 'cropped',
          crop: true,
          scale: 2,
          filter: 'nearest',
        },
      ],
    });
    const report = runBuild(manifest, dir, dir);
    ok(report.ok && report.pack !== null);
    ok(sameRaster(decodePng(readFileSync(join(dir, 'pieces/canvas.png'))), raster));
    deepStrictEqual(
      report.pieces[1]?.steps.map((step) => step.step),
      ['crop', 'resize'],
    );
    const cropped = decodePng(readFileSync(join(dir, 'pieces/cropped.png')));
    deepStrictEqual([cropped.width, cropped.height], [2, 2]);
    deepStrictEqual([...cropped.data], Array(4).fill([77, 88, 99, 255]).flat());
    ok(!existsSync(join(dir, 'marks.css')));
    deepStrictEqual(
      report.pack.frames.map((frame) => frame.name),
      ['canvas', 'cropped'],
    );
    ok(report.pack.usage.includes('this.add.image(x, y, "marks", "canvas");'));

    const sprite = { input: 'mark.png', kind: 'sprite' } as const;
    for (const setting of [{ insets: '1' }, { keep: 2 }, { mode: 'three' }, { targets: ['css'] }]) {
      const invalid = { out: 'invalid/ui.png', pieces: [{ ...sprite, ...setting }] };
      throws(() => readBuildManifest(invalid), /requires a sliced piece/);
    }
    const grouped = {
      out: 'invalid/ui.png',
      pieces: [sprite, { input: 'mark.png', name: 'body', kind: 'slice' } as const],
      groups: [{ name: 'states', pieces: ['mark', 'body'] }],
    };
    throws(() => readBuildManifest(grouped), /"mark" is a sprite/);
    throws(() => runBuild(grouped, dir, dir), /"mark" is a sprite/);
    throws(
      () => runBuild({ out: 'invalid/ui.png', pieces: [{ ...sprite, keep: 2 }] }, dir, dir),
      /requires a sliced piece/,
    );
    ok(!existsSync(join(dir, 'invalid')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * @evidence docs/spec.md#build-groups Validates group membership, compares grouped states after normalizing, applies shared insets, refuses resized members with shared insets, and fails the build without packing on a mismatch.
 * @evidenceReview docs/spec.md#build-groups #5024de0 Checked the assertions against the section and ran this test green with pnpm test.
 */
export function buildsGroups(): void {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-groups-'));
  try {
    writeFileSync(join(dir, 'normal.png'), encodePng(panel(40, 30)));
    writeFileSync(join(dir, 'hover.png'), encodePng(panel(40, 30)));
    writeFileSync(join(dir, 'wide.png'), encodePng(panel(44, 30)));
    const pieces = [{ input: 'normal.png' }, { input: 'hover.png' }, { input: 'wide.png' }];
    const shared = runBuild(
      readBuildManifest({
        out: 'out/ui.png',
        pieces,
        groups: [{ name: 'button', pieces: ['normal', 'hover'], sharedInsets: true }],
      }),
      dir,
      dir,
    );
    ok(shared.ok);
    strictEqual(shared.groups[0]?.applied, true);
    deepStrictEqual(shared.groups[0]?.sharedInsets, { left: 6, right: 6, top: 6, bottom: 6 });
    deepStrictEqual(shared.pieces[0]?.insets, { left: 6, right: 6, top: 6, bottom: 6 });
    ok(shared.pack !== null);

    const mismatch = runBuild(
      readBuildManifest({
        out: 'out2/ui.png',
        pieces,
        groups: [{ name: 'button', pieces: ['normal', 'wide'] }],
      }),
      dir,
      dir,
    );
    strictEqual(mismatch.ok, false);
    strictEqual(mismatch.pack, null);
    strictEqual(mismatch.groups[0]?.ok, false);
    ok(mismatch.groups[0]?.findings.some((finding) => finding.code === 'compare.size'));

    const kept = runBuild(
      readBuildManifest({
        out: 'out4/ui.png',
        pieces: [
          { input: 'normal.png', keep: 1 },
          { input: 'hover.png', keep: 1 },
        ],
        groups: [{ name: 'button', pieces: ['normal', 'hover'], sharedInsets: true }],
      }),
      dir,
      dir,
    );
    ok(kept.ok);
    deepStrictEqual(kept.groups[0]?.sharedInsets, { left: 6, right: 6, top: 6, bottom: 6 });

    const layout = runBuild(
      readBuildManifest({
        out: 'out3/ui.png',
        pieces: [
          { input: 'normal.png', mode: 'nine' },
          { input: 'hover.png', mode: 'three' },
        ],
        groups: [{ name: 'button', pieces: ['normal', 'hover'] }],
      }),
      dir,
      dir,
    );
    strictEqual(layout.ok, false);
    ok(layout.groups[0]?.findings.some((finding) => finding.code === 'build.group-layout'));

    const manifest = (groups: unknown, extra: object = {}): unknown => ({
      out: 'out3/ui.png',
      pieces: [{ input: 'normal.png', ...extra }, { input: 'hover.png' }],
      groups,
    });
    throws(
      () => readBuildManifest(manifest([{ name: 'g', pieces: ['normal', 'nope'] }])),
      /unknown piece "nope"/,
    );
    throws(
      () =>
        readBuildManifest(
          manifest([
            { name: 'g', pieces: ['normal', 'hover'] },
            { name: 'h', pieces: ['normal', 'hover'] },
          ]),
        ),
      /belongs to one group/,
    );
    throws(
      () =>
        readBuildManifest(manifest([{ name: 'g', pieces: ['normal', 'hover'] }], { insets: '4' })),
      /gives insets or padding/,
    );
    throws(() => readBuildManifest(manifest([{ name: 'g', pieces: ['normal'] }])));
    throws(
      () =>
        readBuildManifest(
          manifest([{ name: 'g', pieces: ['normal', 'hover'], sharedInsets: true }], { scale: 2 }),
        ),
      /scale or a size/,
    );
    throws(
      () =>
        readBuildManifest(
          manifest([{ name: 'g', pieces: ['normal', 'hover'], sharedInsets: true }], { width: 80 }),
        ),
      /scale or a size/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * File symlinks need privileges on Windows, so they get their own test with an explicit skip.
 *
 * @evidence docs/spec.md#build-manifest Refuses a piece written through a dangling symlink onto the packed image, and watches where dangling input links will point; skips only when Windows denies creating the link.
 * @evidenceReview docs/spec.md#build-manifest #d4565c8 Checked that the path protections still apply to all piece images and one-frame atlases before any writes.
 */
export function followsDanglingSymlinks(context: TestContext): void {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-link-'));
  try {
    writeFileSync(join(dir, 'bar.png'), encodePng(shadedBar(48, 16)));
    mkdirSync(join(dir, 'parts'));
    try {
      symlinkSync(join(dir, 'out', 'ui.png'), join(dir, 'parts', 'bar.png'), 'file');
    } catch (error) {
      if (
        process.platform === 'win32' &&
        error instanceof Error &&
        'code' in error &&
        error.code === 'EPERM'
      ) {
        context.skip('File symlinks require Windows Developer Mode or symlink privileges.');
        return;
      }
      throw error;
    }
    throws(
      () =>
        runBuild(
          readBuildManifest({
            out: 'out/ui.png',
            piecesDir: 'parts',
            pieces: [{ input: 'bar.png' }],
          }),
          dir,
          dir,
        ),
      /Two build outputs/,
    );
    ok(!existsSync(join(dir, 'out')));
    // A dangling input link is watched where it will point.
    symlinkSync(join(dir, 'later', 'art.png'), join(dir, 'art.png'), 'file');
    ok(watchTargets([join(dir, 'art.png')]).has(join(dir, 'later', 'art.png')));
    // So is an input under a dangling directory link.
    symlinkSync(join(dir, 'moved'), join(dir, 'gone'), 'junction');
    ok(watchTargets([join(dir, 'gone', 'art.png')]).has(join(dir, 'moved', 'art.png')));
    if (process.platform !== 'win32') {
      // An output whose parent link leads through a file fails before any write.
      writeFileSync(join(dir, 'blocked'), '');
      symlinkSync(join(dir, 'blocked', 'child'), join(dir, 'through'), 'dir');
      throws(
        () =>
          runBuild(
            readBuildManifest({ out: 'through/ui.png', pieces: [{ input: 'bar.png' }] }),
            dir,
            dir,
          ),
        /to be a directory/,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * @evidence docs/spec.md#build-manifest Publishes a JSON Schema generated from the manifest type that matches the committed schema file, allows $schema, refuses unknown keys, and is exported by the package.
 * @evidenceReview docs/spec.md#build-manifest #d4565c8 Checked the regenerated schema equality, sprite condition and kind choices against the manifest contract.
 */
export function publishesManifestSchema(): void {
  const schema = buildManifestSchema();
  const committed = readFileSync(
    new URL('../schema/build-manifest.schema.json', import.meta.url),
    'utf8',
  );
  // `pnpm schema` rewrites the file; it must match the type that validates manifests.
  strictEqual(committed, `${JSON.stringify(schema, null, 2)}\n`);
  strictEqual(schema['$schema'], 'https://json-schema.org/draft/2020-12/schema');
  strictEqual(schema.$id, buildManifestSchemaUrl);
  strictEqual(schema['additionalProperties'], false);
  deepStrictEqual(schema['required'], ['out', 'pieces']);
  ok(schema.properties?.['$schema'] !== undefined);
  ok(!committed.includes('#/components/'));
  ok(!committed.includes('readOnly'));
  deepStrictEqual(schemaAt(schema, ['pieces', 0, 'width']), { type: 'integer', minimum: 1 });
  deepStrictEqual(schemaAt(schema, ['pieces', 0, 'kind'])?.['oneOf'], [
    { const: 'slice' },
    { const: 'sprite' },
  ]);
  const pieceSchema = schemaAt(schema, ['pieces', 0]);
  deepStrictEqual(pieceSchema?.['if'], {
    properties: { kind: { const: 'sprite' } },
    required: ['kind'],
  });
  strictEqual(schemaAt(schema, ['pieces', 0])?.['additionalProperties'], false);
  strictEqual(schemaAt(schema, ['groups', 0, 'slack'])?.type, 'integer');
  strictEqual(schemaAt(schema, ['nope', 0]), undefined);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    files: string[];
    exports: Record<string, unknown>;
  };
  ok(pkg.files.includes('schema'));
  strictEqual(pkg.exports['./build-manifest.schema.json'], './schema/build-manifest.schema.json');
}

/**
 * @evidence docs/spec.md#build-target-sizes Checks every requested size on a real button, a fixed-height bar and a resized sprite, including the error fields and skipped pack.
 * @evidenceReview docs/spec.md#build-target-sizes #17876e0 Checked the resized tail's matching and mismatching targets and the display minimum after rebuilding a fully flexible width.
 */
export function checksBuildTargetSizes(): void {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-sizes-'));
  try {
    const button = { input: resolve('examples/real/button.png'), name: 'primary-button' };
    const bar = { input: 'bar.png', mode: 'three', keep: 2 } as const;
    const tail = {
      input: resolve('examples/real/bubble-tail.png'),
      kind: 'sprite',
      width: 57,
      height: 46,
    } as const;
    writeFileSync(join(dir, bar.input), encodePng(shadedBar(48, 12)));
    const passing = runBuild(
      readBuildManifest({
        out: 'good/ui.png',
        pieces: [
          { ...button, targetSizes: ['120x48', '50x40'] },
          { ...bar, targetSizes: ['80X12'] },
          { ...tail, targetSizes: ['57x46'] },
        ],
      }),
      dir,
    );
    ok(passing.ok);
    ok(passing.pack?.files.includes(join(dir, 'good/ui.png')));
    const minimum = { width: 50, height: 40 };
    const large = { width: 120, height: 48 };
    const small = { width: 48, height: 32 };
    deepStrictEqual(passing.pieces[0]?.targetSizes, [
      { requested: large, rendered: large, fits: true },
      { requested: minimum, rendered: minimum, fits: true },
    ]);

    const failed = runBuild(
      readBuildManifest({
        out: 'bad/ui.png',
        css: true,
        pieces: [
          { ...button, targetSizes: ['120x48', '48x32', '90x32'] },
          { ...bar, targetSizes: ['80x20'] },
          { ...tail, targetSizes: ['57x46', '114x93'] },
        ],
      }),
      dir,
    );
    strictEqual(failed.ok, false);
    strictEqual(failed.pack, null);
    for (const suffix of ['png', 'json', 'css']) {
      ok(!existsSync(join(dir, `bad/ui.${suffix}`)));
    }
    deepStrictEqual(
      failed.pieces.map((piece) => piece.ok),
      [false, false, false],
    );
    deepStrictEqual(
      failed.pieces[0]?.targetSizes?.map((size) => size.fits),
      [true, false, false],
    );
    deepStrictEqual(
      failed.pieces[2]?.targetSizes?.map((size) => size.fits),
      [true, false],
    );
    const findings = failed.pieces.flatMap((piece) =>
      piece.findings.filter((finding) => finding.code === 'size.target-mismatch'),
    );
    ok(findings.every((finding) => finding.severity === 'error'));
    deepStrictEqual(
      findings.map((finding) => finding.details),
      [
        { piece: 'primary-button', requested: small, rendered: minimum, minSize: minimum },
        {
          piece: 'primary-button',
          requested: { width: 90, height: 32 },
          rendered: { width: 90, height: 40 },
          minSize: minimum,
        },
        {
          piece: 'bar',
          requested: { width: 80, height: 20 },
          rendered: { width: 80, height: 12 },
          minSize: { width: 10, height: 12 },
        },
        {
          piece: 'bubble-tail',
          requested: { width: 114, height: 93 },
          rendered: { width: 57, height: 46 },
          minSize: { width: 57, height: 46 },
        },
      ],
    );
    ok(
      findings[0]?.message.includes(
        'Piece "primary-button" requests 48x32 and renders at 50x40. Minimum display size is 50x40.',
      ),
    );
    const tailMismatch = findings.find((finding) => finding.details?.['piece'] === 'bubble-tail');
    ok(
      tailMismatch?.message.includes(
        'Piece "bubble-tail" requests 114x93 and renders at 57x46. Minimum display size is 57x46. Every targetSizes entry for a sprite must match its one prepared size.',
      ),
      tailMismatch?.message,
    );

    for (const invalid of [
      '48',
      '48.5x32',
      '-1x32',
      '9007199254740992x32',
      { width: 48, height: 32 },
    ]) {
      throws(
        () =>
          readBuildManifest({
            out: 'ui.png',
            pieces: [{ ...button, targetSizes: ['120x48', invalid] }],
          }),
        /pieces\[0\]\.targetSizes\[1\].*WIDTHxHEIGHT/,
      );
    }
    throws(
      () =>
        runBuild({ out: 'invalid/ui.png', pieces: [bar, { ...button, targetSizes: ['bad'] }] }, dir),
      BuildManifestError,
    );
    ok(!existsSync(join(dir, 'invalid')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

void test(
  'build checks per-piece display sizes and reports every mismatch',
  checksBuildTargetSizes,
);

void test('build checks the resolved shared insets and the smallest renderable pixel', () => {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-group-sizes-'));
  try {
    const hover = panel(40, 30);
    fillRect(hover, 6, 6, 28, 18, rim);
    fillRect(hover, 7, 7, 26, 16, fill);
    writeFileSync(join(dir, 'normal.png'), encodePng(panel(40, 30, 2)));
    writeFileSync(join(dir, 'hover.png'), encodePng(hover));
    const pieces = [{ input: 'normal.png', targetSizes: ['12x12'] }, { input: 'hover.png' }];
    const single = runBuild({ out: 'single/ui.png', pieces }, dir);
    ok(single.ok);
    ok(single.pieces[1] && !('targetSizes' in single.pieces[1]));
    const grouped = runBuild(
      {
        out: 'group/ui.png',
        pieces,
        groups: [{ name: 'buttons', pieces: ['normal', 'hover'], sharedInsets: true }],
      },
      dir,
    );
    ok(grouped.groups[0]?.applied && grouped.groups[0].ok);
    strictEqual(grouped.pack, null);
    deepStrictEqual(grouped.pieces[0]?.targetSizes, [
      { requested: { width: 12, height: 12 }, rendered: { width: 14, height: 14 }, fits: false },
    ]);

    const solid = createRaster(8, 8);
    fillRect(solid, 0, 0, 8, 8, fill);
    writeFileSync(join(dir, 'solid.png'), encodePng(solid));
    const solidPiece = { input: 'solid.png', mode: 'three', insets: '0' } as const;
    const empty = runBuild(
      { out: 'empty/ui.png', pieces: [{ ...solidPiece, targetSizes: [] }] },
      dir,
    );
    ok(empty.ok);
    deepStrictEqual(empty.pieces[0]?.targetSizes, []);
    const zero = runBuild(
      { out: 'zero/ui.png', pieces: [{ ...solidPiece, keep: 2, targetSizes: ['0x0'] }] },
      dir,
    );
    const mismatch = zero.pieces[0]?.findings.find(
      (finding) => finding.code === 'size.target-mismatch',
    );
    deepStrictEqual(mismatch?.details?.['minSize'], { width: 1, height: 8 });
    ok(zero.pieces[0]?.steps.some((step) => step.step === 'rebuild'));
    deepStrictEqual(zero.pieces[0]?.minSize, { width: 1, height: 8 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test('build manifest', buildsManifests);
void test('build packs the real speech bubble with a plain tail', buildsBubbleWithSpriteTail);
void test('build prepares plain sprite canvases', preparesBuildSprites);
void test('build groups', buildsGroups);
void test('build follows dangling symlinks', followsDanglingSymlinks);
void test('build manifest schema', publishesManifestSchema);

/**
 * @evidence docs/spec.md#build-manifest Refuses a piece whose input does not exist by naming the piece, suggests the closest target for a typo, and reports every path relative to the manifest's directory.
 * @evidenceReview docs/spec.md#build-manifest #d4565c8 Checked the relative image, atlas and export paths alongside the sprite report assertions.
 */
export function reportsRelativePaths(): void {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-relative-'));
  try {
    writeFileSync(join(dir, 'bar.png'), encodePng(shadedBar(48, 12)));
    throws(
      () =>
        runBuild(readBuildManifest({ out: 'ui.png', pieces: [{ input: 'missing.png' }] }), dir, dir),
      {
        message: /pieces\[0\]\.input missing\.png does not exist/u,
      },
    );
    throws(
      () => readBuildManifest({ out: 'ui.png', pieces: [{ input: 'bar.png', targets: ['phasr'] }] }),
      { message: /Did you mean phaser\?/u },
    );
    const report = runBuild(
      readBuildManifest({
        out: 'out/ui.png',
        pieces: [{ input: 'bar.png', mode: 'three', targets: ['css'] }],
      }),
      dir,
      dir,
    );
    const relativeReport = relativeBuildReport(report, dir);
    const piece = relativeReport.pieces[0];
    strictEqual(piece?.input, 'bar.png');
    strictEqual(piece.image, join('out', 'pieces', 'bar.png'));
    ok(relativeReport.files.length > 0);
    ok(
      [...relativeReport.files, ...piece.exports.flatMap((exported) => exported.files)].every(
        (file) => !isAbsolute(file),
      ),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
void test('build report paths', reportsRelativePaths);

/**
 * @evidence docs/spec.md#build-manifest Builds a piece for the Unity and Defold targets, which write no file, and keeps each export's usage in the piece report so their border values are not lost.
 * @evidenceReview docs/spec.md#build-manifest #d4565c8 Checked the Unity and Defold usage assertions for default sliced pieces alongside the sprite-specific Phaser path.
 */
export function reportsExportUsage(): void {
  const dir = mkdtempSync(join(tmpdir(), 'slicewright-build-usage-'));
  try {
    writeFileSync(join(dir, 'dialog.png'), encodePng(panel(80, 60, 4)));
    const report = runBuild(
      readBuildManifest({
        out: 'out/ui.png',
        pieces: [{ input: 'dialog.png', name: 'dialog', targets: ['unity', 'defold'] }],
      }),
      dir,
      dir,
    );
    strictEqual(report.ok, true);
    const exports = report.pieces[0]?.exports ?? [];
    deepStrictEqual(
      exports.map((exported) => [exported.target, exported.files.length]),
      [
        ['unity', 0],
        ['defold', 0],
      ],
    );
    ok(exports[0]?.usage.includes('spriteBorder'), exports[0]?.usage);
    ok(exports[1]?.usage.includes('slice9'), exports[1]?.usage);
    deepStrictEqual(
      relativeBuildReport(report, dir).pieces[0]?.exports.map((exported) => exported.usage),
      exports.map((exported) => exported.usage),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
void test('build export usage', reportsExportUsage);
