import { deepStrictEqual, ok, strictEqual, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';

import { encode } from 'fast-png';

import { defaultInspectOptions, inspectRaster } from '../src/inspect.js';
import { layoutFromInsets, renderedLayoutSize } from '../src/layout.js';
import { createSingleFrameAtlas, inspectAtlas, missingAtlasFrameMessage } from '../src/phaser.js';
import { decodePng, encodePng } from '../src/png.js';
import { buildPromptPlan } from '../src/prompt.js';
import { createRaster, pixelOffset } from '../src/raster.js';
import { renderLayout, renderPreviewSheet, renderSlices } from '../src/render.js';
import { insetsToScale9Borders, isThreeSlice, scale9BordersToInsets } from '../src/slices.js';
import { fillRect, ornament, panel, sameRaster, shadedBar } from './fixtures.js';

function pixel(raster: ReturnType<typeof createRaster>, x: number, y: number): number[] {
  const offset = pixelOffset(raster, x, y);
  return Array.from(raster.data.subarray(offset, offset + 4));
}

function withTransparentColor(png: Uint8Array, samples: number[]): Uint8Array {
  const chunk = Buffer.alloc(12 + samples.length * 2);
  chunk.writeUInt32BE(samples.length * 2);
  chunk.write('tRNS', 4);
  samples.forEach((sample, index) => chunk.writeUInt16BE(sample, 8 + 2 * index));
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  // The signature and the complete IHDR chunk occupy the first 33 bytes.
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
}

/**
 * @evidence docs/spec.md#png-input Checks original-depth color keys, palette and explicit alpha, and conversion to straight RGBA8.
 * @evidenceReview docs/spec.md#png-input #633e66e Checked keyed neighbors with the same high byte, one- and two-pixel RGB inputs, suggested palettes, and indexed alpha against the revised section.
 */
export function convertsPngLayoutsToRgba(): void {
  const source = panel(20, 16, 2);
  ok(sameRaster(decodePng(encodePng(source)), source));

  const wide = encode({
    width: 1,
    height: 1,
    depth: 16,
    channels: 3,
    data: new Uint16Array([0x1234, 0xabcd, 0xff00]),
  });
  deepStrictEqual(pixel(decodePng(wide), 0, 0), [0x12, 0xab, 0xff, 255]);

  const gray = encode({
    width: 2,
    height: 1,
    depth: 8,
    channels: 2,
    data: new Uint8Array([10, 20, 30, 40]),
  });
  deepStrictEqual(pixel(decodePng(gray), 1, 0), [30, 30, 30, 40]);

  for (const depth of [8, 16] as const) {
    const samples = depth === 8 ? Uint8Array : Uint16Array;
    const key = depth === 8 ? 0x34 : 0x1234;
    const key8 = depth === 8 ? 0x34 : 0x12;
    const neighbor8 = depth === 8 ? 0x35 : 0x12;
    const grayscale = encode({
      width: 2,
      height: 1,
      depth,
      channels: 1,
      data: samples.of(key, key + 1),
    });
    const keyedGray = decodePng(withTransparentColor(grayscale, [key]));
    deepStrictEqual(pixel(keyedGray, 0, 0), [key8, key8, key8, 0]);
    deepStrictEqual(pixel(keyedGray, 1, 0), [neighbor8, neighbor8, neighbor8, 255]);

    const data = samples.of(key, 0, key, key, 0, key + 1, key, 1, key, key + 1, 0, key);
    for (const width of [1, 2, 4]) {
      const rgb = encode({
        width,
        height: 1,
        depth,
        channels: 3,
        data: data.subarray(0, width * 3),
      });
      const keyedRgb = decodePng(withTransparentColor(rgb, [key, 0, key]));
      deepStrictEqual(pixel(keyedRgb, 0, 0), [key8, 0, key8, 0]);
      for (let x = 1; x < width; x += 1) {
        strictEqual(pixel(keyedRgb, x, 0)[3], 255);
      }
    }
  }

  for (const channels of [3, 4]) {
    const color = [90, 70, 50, 120];
    const suggested = encode({
      width: 1,
      height: 1,
      channels,
      data: Uint8Array.from(color.slice(0, channels)),
      palette: [[1, 2, 3]],
    });
    deepStrictEqual(pixel(decodePng(suggested), 0, 0), [90, 70, 50, channels === 4 ? 120 : 255]);
  }
  const indexed = encode({
    width: 2,
    height: 1,
    channels: 1,
    depth: 1,
    data: Uint8Array.of(0b01000000),
    palette: [
      [1, 2, 3, 64],
      [4, 5, 6, 255],
    ],
  });
  deepStrictEqual([...decodePng(indexed).data], [1, 2, 3, 64, 4, 5, 6, 255]);

  throws(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])), /Not a PNG/);
}

/**
 * @evidence docs/spec.md#preview-sheet Renders the source size losslessly, keeps corners at larger sizes, tiles whole periods, and lays out the sheet cells.
 * @evidenceReview docs/spec.md#preview-sheet #7768c1d Checked cell ordering, dimensions, zoom and sheet limits against the renderable minimum.
 */
export function rendersSlicesAndPreviewSheets(): void {
  const source = panel(40, 30);
  const { insets, mode } = inspectRaster(source);
  ok(sameRaster(renderSlices(source, insets, 40, 30), source));

  const large = renderSlices(source, insets, 120, 90);
  strictEqual(large.width, 120);
  deepStrictEqual(pixel(large, 3, 3), [...ornament]);
  deepStrictEqual(pixel(large, 116, 86), [...ornament]);
  deepStrictEqual(pixel(large, 60, 45), pixel(source, 20, 15));

  const clamped = renderSlices(source, insets, 4, 4);
  deepStrictEqual([clamped.width, clamped.height], [12, 12]);

  const stripes = createRaster(12, 2);
  for (let x = 0; x < 12; x += 1) {
    fillRect(stripes, x, 0, 1, 2, x % 2 === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255]);
  }
  const tiled = renderSlices(stripes, { left: 2, right: 2, top: 0, bottom: 0 }, 20, 2, {
    tileX: true,
    tileY: false,
  });
  const row = Array.from({ length: 20 }, (_, x) => pixel(tiled, x, 0)[0]);
  deepStrictEqual(
    row,
    Array.from({ length: 20 }, (_, x) => (x % 2 === 0 ? 255 : 0)),
  );

  const sheet = renderPreviewSheet(source, inspectRaster(source).layout);
  deepStrictEqual(
    sheet.cells.map((cell) => cell.label),
    ['guides', 'source', 'min', 'wide', 'tall', 'double'],
  );
  const double = sheet.cells.at(-1);
  deepStrictEqual([double?.width, double?.height], [80, 60]);
  ok(sheet.raster.width > 40 * 6);

  const bar = shadedBar(48, 12);
  const barReport = inspectRaster(bar);
  const barSheet = renderPreviewSheet(bar, barReport.layout);
  strictEqual(
    barSheet.cells.some((cell) => cell.label === 'tall'),
    false,
  );
  ok(barSheet.cells.every((cell) => cell.height === 12));

  // Rows wrap before a cell that would cross the maximum width.
  const wrapped = renderPreviewSheet(source, inspectRaster(source).layout, { maxWidth: 200 });
  deepStrictEqual(
    wrapped.cells.map((cell) => [cell.label, cell.x, cell.y]),
    [
      ['guides', 16, 16],
      ['source', 72, 16],
      ['min', 128, 16],
      ['wide', 16, 62],
      ['tall', 132, 62],
      ['double', 16, 153],
    ],
  );
  deepStrictEqual([wrapped.raster.width, wrapped.raster.height], [188, 229]);

  // Chosen cells keep sheet order, and zoom repeats each pixel.
  const zoomed = renderPreviewSheet(bar, barReport.layout, { cells: ['wide', 'source'], zoom: 3 });
  deepStrictEqual(
    zoomed.cells.map((cell) => [cell.label, cell.width, cell.height]),
    [
      ['source', 144, 36],
      ['wide', 360, 36],
    ],
  );
  // Every pixel of a zoomed cell, block edges included, is its source pixel.
  const cell = zoomed.cells[0];
  for (let y = 0; y < 36; y += 1) {
    for (let x = 0; x < 144; x += 1) {
      deepStrictEqual(
        pixel(zoomed.raster, (cell?.x ?? 0) + x, (cell?.y ?? 0) + y),
        pixel(bar, Math.floor(x / 3), Math.floor(y / 3)),
      );
    }
  }
  // A cell wider than the maximum width sits alone in its row.
  const lone = renderPreviewSheet(bar, barReport.layout, { zoom: 8, maxWidth: 900 });
  const wide = lone.cells.find((item) => item.label === 'wide');
  strictEqual(wide?.x, 16);
  ok(lone.cells.every((item) => item === wide || item.y !== wide?.y));

  // A cell the layout cannot show, a bad zoom, or no cells is refused.
  throws(() => renderPreviewSheet(bar, barReport.layout, { cells: ['tall'] }), /no tall/);
  throws(() => renderPreviewSheet(bar, barReport.layout, { zoom: 1.5 }), RangeError);
  throws(() => renderPreviewSheet(bar, barReport.layout, { zoom: 9 }), RangeError);
  throws(() => renderPreviewSheet(bar, barReport.layout, { cells: [] }), RangeError);
  // A sheet over the size limit fails before anything renders.
  throws(
    () => renderPreviewSheet(panel(800, 800), inspectRaster(panel(800, 800)).layout, { zoom: 8 }),
    /preview sheet would be/,
  );
  throws(() => renderPreviewSheet(bar, barReport.layout, { maxWidth: 0 }), RangeError);
  // A layout for another image is refused even when no cell would render it.
  throws(
    () => renderPreviewSheet(source, barReport.layout, { cells: ['guides'] }),
    /layout is 48x12/,
  );
}

/**
 * @evidence docs/spec.md#phaser-scale9borders Converts both ways, applies Phaser's three-slice rule, and writes a loadable one-frame atlas.
 * @evidenceReview docs/spec.md#phaser-scale9borders #257e889 Reread the border conversion and the one-frame atlas. The new multi-region exception is covered in the layout tests, not here.
 */
export function convertsToPhaserBorders(): void {
  const insets = { left: 6, right: 8, top: 5, bottom: 7 };
  const borders = insetsToScale9Borders(insets, 40, 30);
  deepStrictEqual(borders, { x: 6, y: 5, w: 26, h: 18 });
  deepStrictEqual(scale9BordersToInsets(borders, 40, 30), insets);

  const three = scale9BordersToInsets({ x: 5, y: 0, w: 38, h: 12 }, 48, 12);
  strictEqual(isThreeSlice(three), true);

  const atlas = createSingleFrameAtlas('button', 'button.png', 40, 30, insets);
  deepStrictEqual(atlas.frames['button'], {
    frame: { x: 0, y: 0, w: 40, h: 30 },
    rotated: false,
    trimmed: false,
    spriteSourceSize: { x: 0, y: 0, w: 40, h: 30 },
    sourceSize: { w: 40, h: 30 },
    scale9Borders: borders,
  });
  strictEqual(atlas.meta?.image, 'button.png');
}

/**
 * @evidence docs/spec.md#atlas-frames Checks hash and array atlases for trimming, rotation, out-of-frame borders, missing frames, and frame pixels.
 * @evidenceReview docs/spec.md#atlas-frames #0dc6d1b Checked the assertions against the section and ran this test green with pnpm test.
 */
export function checksAtlasFrames(): void {
  const image = createRaster(80, 30);
  const button = panel(40, 30);
  for (let y = 0; y < 30; y += 1) {
    image.data.set(button.data.subarray(y * 160, y * 160 + 160), y * 320);
    image.data.set(button.data.subarray(y * 160, y * 160 + 160), y * 320 + 160);
  }
  const frame = { x: 0, y: 0, w: 40, h: 30 };
  const borders = { x: 6, y: 6, w: 28, h: 18 };

  const hash = inspectAtlas(
    {
      frames: {
        good: { frame, scale9Borders: borders, trimmed: false },
        trimmed: { frame: { ...frame, x: 40 }, scale9Borders: borders, trimmed: true },
        plain: { frame },
      },
      meta: { image: 'ui.png', size: { w: 80, h: 30 } },
    },
    image,
    defaultInspectOptions,
  );
  strictEqual(hash.format, 'hash');
  deepStrictEqual(
    hash.frames.map((item) => [item.name, item.ok]),
    [
      ['good', true],
      ['trimmed', false],
    ],
  );
  ok(hash.frames[1]?.findings.some((item) => item.code === 'atlas.trimmed'));

  const array = inspectAtlas(
    {
      frames: [
        { filename: 'rotated', frame, rotated: true, scale9Borders: borders },
        { filename: 'outside', frame, scale9Borders: { x: 6, y: 6, w: 40, h: 18 } },
        { filename: 'stretchy', frame, scale9Borders: { x: 2, y: 6, w: 32, h: 18 } },
        { filename: 'fractional', frame: { ...frame, y: 0.5 }, scale9Borders: borders },
        { filename: 'beyond', frame: { ...frame, x: 41 }, scale9Borders: borders },
      ],
    },
    image,
    defaultInspectOptions,
  );
  strictEqual(array.format, 'array');
  const byName = new Map(array.frames.map((item) => [item.name, item]));
  strictEqual(byName.get('rotated')?.ok, true);
  ok(byName.get('rotated')?.findings.some((item) => item.code === 'atlas.rotated'));
  ok(byName.get('outside')?.findings.some((item) => item.code === 'atlas.borders-outside-frame'));
  // A rectangle that is not whole pixels, or leaves the image, is refused by name.
  ok(
    byName.get('fractional')?.findings.some(
      (item) => item.code === 'atlas.frame-outside-image' && item.message.includes('whole-pixel'),
    ),
  );
  ok(
    byName.get('beyond')?.findings.some(
      (item) => item.code === 'atlas.frame-outside-image' && item.message.includes('lies outside'),
    ),
  );
  ok(
    byName
      .get('stretchy')
      ?.inspection?.findings.some((item) => item.code === 'stretch.x.nonuniform'),
  );
  strictEqual(array.ok, false);

  const missing = inspectAtlas({ frames: {} }, image, defaultInspectOptions, 'nope');
  ok(missing.findings.some((item) => item.code === 'atlas.frame-missing'));
  throws(() => inspectAtlas({ textures: [] }, image, defaultInspectOptions));
}

/**
 * @evidence docs/spec.md#generation-prompts Plans structural prompts, three-slice bars, chroma backgrounds, and follow-up steps.
 * @evidenceReview docs/spec.md#generation-prompts #8589781 Checked the assertions against the section and ran this test green with pnpm test.
 */
export function plansGenerationPrompts(): void {
  const button = buildPromptPlan({
    kind: 'button',
    style: 'glossy candy UI',
    background: 'transparent',
    pixelArt: false,
  });
  strictEqual(button.mode, 'nine');
  ok(button.prompt.startsWith('A single game UI button background, glossy candy UI.'));
  ok(button.prompt.includes('No text'));
  ok(button.prompt.includes('decoration in the four corners'));
  ok(button.prompt.includes('no rope, chain'));
  ok(button.avoid.some((item) => item.includes('running along the edges')));
  ok(button.prompt.includes('Transparent background'));
  ok(button.avoid.includes('text or icons on the element'));

  const bar = buildPromptPlan({
    kind: 'bar',
    style: '16-bit fantasy',
    background: 'chroma-green',
    pixelArt: true,
  });
  strictEqual(bar.mode, 'three');
  ok(bar.prompt.includes('stretched horizontally only'));
  ok(bar.prompt.includes('two end caps'));
  ok(bar.prompt.includes('no wood grain or texture running along the bar'));
  ok(bar.prompt.includes('#00FF00'));
  ok(bar.prompt.includes('pixel art'));
  ok(bar.afterGeneration[0]?.includes('despill'));
  ok(bar.afterGeneration.some((step) => step.includes('slicewright inspect')));

  const fill = buildPromptPlan({
    kind: 'bar-fill',
    style: 'sci-fi HUD, glowing cyan energy',
    background: 'chroma-magenta',
    pixelArt: false,
  });
  strictEqual(fill.mode, 'three');
  ok(fill.prompt.startsWith('The fill of a single horizontal game UI progress bar'));
  ok(fill.prompt.includes('no frame, rim, or track of its own'));
  ok(fill.prompt.includes('Keep both ends short and simple'));
  ok(fill.prompt.includes('stretched horizontally only'));
  ok(fill.afterGeneration.some((step) => step.includes("track's content height")));
  ok(fill.afterGeneration.some((step) => step.includes('--mode three')));

  // A bubble body has no tail; the tail is a sprite matched to the body's outline.
  const bubble = buildPromptPlan({
    kind: 'bubble',
    style: 'comic',
    background: 'chroma-green',
    pixelArt: false,
  });
  strictEqual(bubble.mode, 'nine');
  ok(bubble.prompt.includes('no tail, pointer, or notch'));
  const tailPlan = buildPromptPlan({
    kind: 'bubble-tail',
    style: 'comic',
    background: 'chroma-green',
    pixelArt: false,
  });
  strictEqual(tailPlan.mode, 'sprite');
  ok(tailPlan.prompt.includes('never stretched'));
  ok(tailPlan.prompt.includes('no outline along it'));
  ok(tailPlan.avoid.includes('an outline along the top edge of the tail'));
  ok(tailPlan.afterGeneration.some((step) => step.includes('--match-outline')));
  strictEqual(
    tailPlan.afterGeneration.some((step) => step.includes('slicewright inspect')),
    false,
  );
  // atlas takes no --mode, so the plan names only the commands that do.
  strictEqual(
    fill.afterGeneration.some((step) => step.includes('every later command')),
    false,
  );
  // The fill replaces the track's end-cap rule rather than adding to it.
  strictEqual(fill.prompt.includes('two end caps'), false);
  ok(bar.afterGeneration.some((step) => step.startsWith('Downscale to the target UI size')));
}

/**
 * @evidence docs/spec.md#preview-sheet Compares reported sizes, rendered rasters and target cells for clamped, exact and fixed-axis requests.
 * @evidenceReview docs/spec.md#preview-sheet #7768c1d Checked the report, finding and actual size for a layout with no fixed pixels on either axis.
 */
export function checksTargetDisplaySizes(): void {
  const art = panel(40, 30);
  const insets = { left: 5, right: 5, top: 5, bottom: 5 };
  for (const [shape, expected] of [
    ['nine', { width: 10, height: 50 }],
    ['three', { width: 10, height: 30 }],
    ['three-vertical', { width: 40, height: 50 }],
  ] as const) {
    const layout = layoutFromInsets(insets, art.width, art.height, { shape });
    const requested = { width: 6, height: 50 };
    const inspect = (targetSize: typeof requested) =>
      inspectRaster(art, { ...defaultInspectOptions, layout, targetSize });
    const report = inspect(requested);
    deepStrictEqual(report.targetSize, { requested, rendered: expected, fits: false });
    const mismatch = report.findings.find((f) => f.code === 'size.target-mismatch');
    ok(mismatch?.severity === 'error');
    deepStrictEqual(mismatch?.details, {
      requested,
      rendered: expected,
      minSize: report.minSize,
    });
    ok(
      mismatch?.message.includes(
        `Minimum display size is ${report.minSize.width}x${report.minSize.height}.`,
      ),
    );
    const raster = renderLayout(art, layout, requested.width, requested.height);
    deepStrictEqual([raster.width, raster.height], [expected.width, expected.height]);
    const sheet = renderPreviewSheet(art, layout, {
      targetSize: requested,
      zoom: 2,
      cells: ['target'],
    });
    deepStrictEqual(sheet.cells, [
      { label: 'target', x: 16, y: 16, width: expected.width * 2, height: expected.height * 2 },
    ]);
    deepStrictEqual(inspect(expected).targetSize, {
      requested: expected,
      rendered: expected,
      fits: true,
    });
  }
  const layout = layoutFromInsets({ left: 0, right: 0, top: 0, bottom: 0 }, 40, 30);
  const zero = { width: 0, height: 0 };
  const minimum = { width: 1, height: 1 };
  deepStrictEqual(renderedLayoutSize(layout, zero), minimum);
  const report = inspectRaster(art, { ...defaultInspectOptions, layout, targetSize: zero });
  const mismatch = report.findings.find((finding) => finding.code === 'size.target-mismatch');
  deepStrictEqual(report.minSize, minimum);
  deepStrictEqual(mismatch?.details, { requested: zero, rendered: minimum, minSize: minimum });
  ok(mismatch?.message.includes('Minimum display size is 1x1.'));
  throws(() => renderedLayoutSize(layout, { width: -1, height: 10 }), RangeError);
  throws(() => renderPreviewSheet(art, layout, { cells: ['target'] }), /target-size/);
  throws(
    () => renderPreviewSheet(art, layout, { targetSize: { width: 20000, height: 1 } }),
    /sheet would be/,
  );
}

/**
 * @evidence docs/spec.md#atlas-frame-previews Names the missing frame and lists available names, truncated when the list is long.
 * @evidenceReview docs/spec.md#atlas-frame-previews #683bd26 Checked quoting, single-line control escapes and the remaining count across 10,000 distinct names and repeated entries.
 */
export function listsMissingAtlasFrames(): void {
  strictEqual(missingAtlasFrameMessage('gone', []), 'Frame "gone" is not in the atlas.');
  strictEqual(
    missingAtlasFrameMessage('gone', ['tail', 'meter']),
    'Frame "gone" is not in the atlas. Available: "tail", "meter".',
  );
  strictEqual(
    missingAtlasFrameMessage('gone', ['a', 'a', 'b']),
    'Frame "gone" is not in the atlas. Available: "a", "b".',
  );
  strictEqual(
    missingAtlasFrameMessage('not\nhere', [
      'red, blue',
      'a"b',
      'c\\d',
      '눈',
      '\u007f\u0085\u2028\u2068',
    ]),
    String.raw`Frame "not\nhere" is not in the atlas. Available: "red, blue", "a\"b", "c\\d", "눈", "\u007f\u0085\u2028\u2068".`,
  );
  const names = Array.from({ length: 10_000 }, (_, index) => `f${index + 1}`);
  strictEqual(
    missingAtlasFrameMessage('gone', [...names, 'f1', 'f9']),
    'Frame "gone" is not in the atlas. Available: "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", and 9992 more.',
  );
}

void test('PNG input', convertsPngLayoutsToRgba);
void test('rendering and preview sheets', rendersSlicesAndPreviewSheets);
void test('target display sizes', checksTargetDisplaySizes);
void test('Phaser scale9Borders', convertsToPhaserBorders);
void test('atlas frames', checksAtlasFrames);
void test('missing atlas frames', listsMissingAtlasFrames);
void test('generation prompts', plansGenerationPrompts);
