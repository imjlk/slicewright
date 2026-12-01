import { diagnosticMarkers, renderDiagnostics, type DiagnosticMarker } from './diagnostics.js';
import type { Finding } from './inspect.js';
import { createRaster, pixelOffset, type Raster, type Rect, type Size } from './raster.js';
import {
  flexibleSegments,
  layoutFromInsets,
  minimumLayoutSize,
  renderedLayoutSize,
  type AxisLayout,
  type Segment,
  type SliceLayout,
} from './layout.js';
import type { SliceInsets } from './slices.js';

export interface RenderOptions {
  readonly tileX: boolean;
  readonly tileY: boolean;
}

/** The cells a preview sheet can show, in sheet order. */
export const previewCellLabels = [
  'guides',
  'source',
  'min',
  'wide',
  'tall',
  'double',
  'target',
  'diagnostics',
] as const;
export type PreviewCellLabel = (typeof previewCellLabels)[number];

export interface PreviewCell extends Rect {
  readonly label: PreviewCellLabel;
}

export interface OmittedPreviewCell {
  readonly label: PreviewCellLabel;
  readonly reason: string;
}

export interface PreviewSheet {
  readonly raster: Raster;
  readonly cells: readonly PreviewCell[];
  /** What the diagnostics cell marks; empty when it has nothing to show. */
  readonly markers: readonly DiagnosticMarker[];
  /** Requested cells left out of the sheet, with the reason for each. */
  readonly omitted: readonly OmittedPreviewCell[];
}

export interface PreviewOptions {
  /** Unzoomed display size for the optional target cell. */
  readonly targetSize?: Size;
  /** Cells to show, in sheet order; every cell the layout allows when omitted. */
  readonly cells?: readonly PreviewCellLabel[];
  /** Whole-number nearest-neighbor scale for every cell, 1 to 8. */
  readonly zoom?: number;
  /** Width at which cells wrap to a new row; a wider cell sits alone in its row. */
  readonly maxWidth?: number;
  /** Findings whose locations the diagnostics cell marks. */
  readonly findings?: readonly Finding[];
}

/** Default row width: wide enough for most art, narrow enough for image viewers. */
export const defaultPreviewMaxWidth = 2048;
const maximumZoom = 8;
const maximumSheetSide = 16384;
/** 64 megapixels: 256 MB of RGBA, about what an image viewer still opens. */
const maximumSheetPixels = 64 * 2 ** 20;

const padding = 16;
const checkerSize = 8;
const maximumCellSize = 4096;
const tint = [255, 0, 200, 72] as const;
const contentOutline = [0, 220, 255, 255] as const;

/**
 * Renders insets at a new size; a thin wrapper over `renderLayout`.
 */
export function renderSlices(
  source: Raster,
  insets: SliceInsets,
  width: number,
  height: number,
  options: RenderOptions = { tileX: false, tileY: false },
): Raster {
  return renderLayout(
    source,
    layoutFromInsets(insets, source.width, source.height, {
      tile: { x: options.tileX, y: options.tileY },
    }),
    width,
    height,
  );
}

/**
 * Renders a layout at a new size, sampling the nearest source pixel. Fixed
 * segments keep their size; flexible segments share the remaining length in
 * proportion to their source size. Tiled segments repeat a whole number of
 * tiles, at least one, each scaled to fill the segment: the count rounds down
 * as Phaser does, or to the nearest whole number to match CSS `round`. A size
 * below the fixed segments is raised to them, and an axis with nothing
 * flexible keeps its source length.
 *
 * @evidence docs/spec.md#preview-sheet Keeps fixed segments unscaled, shares the rest among flexible segments, and tiles whole tiles with nearest sampling.
 * @evidenceReview docs/spec.md#preview-sheet #aaa1847 Checked that actual dimensions drive axis mapping while fixed sections, tile counts, and nearest sampling keep their prior behavior.
 * @evidence docs/spec.md#slice-layouts Renders any number of fixed, stretched, and tiled segments per axis.
 * @evidenceReview docs/spec.md#slice-layouts #fc52f65 Checked this code against the section line by line and ran describesSliceLayouts green with pnpm test.
 */
export function renderLayout(
  source: Raster,
  layout: SliceLayout,
  width: number,
  height: number,
  tileCount: 'floor' | 'round' = 'floor',
): Raster {
  if (layout.x.length !== source.width || layout.y.length !== source.height) {
    throw new RangeError(
      `The layout is ${layout.x.length}x${layout.y.length} but the image is ${source.width}x${source.height}.`,
    );
  }
  const size = renderedLayoutSize(layout, { width, height });
  const columns = axisMap(layout.x, size.width, tileCount);
  const rows = axisMap(layout.y, size.height, tileCount);
  const out = createRaster(columns.length, rows.length);
  rows.forEach((sourceY, y) => {
    columns.forEach((sourceX, x) => {
      const from = pixelOffset(source, sourceX, sourceY);
      out.data.set(source.data.subarray(from, from + 4), pixelOffset(out, x, y));
    });
  });
  return out;
}

/**
 * Lays the source, its tinted flexible segments with the content box outlined,
 * and several resized versions over a checkerboard, in rows that wrap at a
 * maximum width. Axes that cannot resize are not resized, so the cells that
 * would resize them are left out. The caller can choose cells and zoom every
 * cell by a whole number with nearest sampling.
 *
 * @evidence docs/spec.md#preview-sheet Builds the guides, source, minimum, wide, tall, and doubled cells, lets the caller pick and zoom them, wraps rows at the maximum width, and omits a requested diagnostics cell when no finding marks a place.
 * @evidenceReview docs/spec.md#preview-sheet #aaa1847 Rechecked cell selection after a requested diagnostics cell with no markers is omitted instead of failing the sheet.
 */
export function renderPreviewSheet(
  source: Raster,
  layout: SliceLayout,
  options: PreviewOptions = {},
): PreviewSheet {
  // Checked here too: a guides-only sheet never reaches renderLayout's check.
  if (layout.x.length !== source.width || layout.y.length !== source.height) {
    throw new RangeError(
      `The layout is ${layout.x.length}x${layout.y.length} but the image is ${source.width}x${source.height}.`,
    );
  }
  const zoom = options.zoom ?? 1;
  const maxWidth = options.maxWidth ?? defaultPreviewMaxWidth;
  if (!Number.isInteger(zoom) || zoom < 1 || zoom > maximumZoom) {
    throw new RangeError(
      `The preview zoom must be a whole number from 1 to ${maximumZoom}, got ${zoom}.`,
    );
  }
  if (!Number.isInteger(maxWidth) || maxWidth < 1) {
    throw new RangeError(`The preview width must be a positive whole number, got ${maxWidth}.`);
  }
  const cap = (value: number): number => Math.min(Math.round(value), maximumCellSize);
  const minimum = minimumLayoutSize(layout);
  const resizesX = flexibleSegments(layout.x).length > 0;
  const resizesY = flexibleSegments(layout.y).length > 0;
  const available = new Map<PreviewCellLabel, readonly [number, number]>([
    ['guides', [source.width, source.height]],
    ['source', [source.width, source.height]],
    ['min', [Math.max(minimum.width, 1), Math.max(minimum.height, 1)]],
  ]);
  if (resizesX) {
    available.set('wide', [cap(source.width * 2.5), source.height]);
  }
  if (resizesY) {
    available.set('tall', [source.width, cap(source.height * 2.5)]);
  }
  available.set('double', [
    resizesX ? cap(source.width * 2) : source.width,
    resizesY ? cap(source.height * 2) : source.height,
  ]);
  if (options.targetSize !== undefined) {
    const size = renderedLayoutSize(layout, options.targetSize);
    available.set('target', [size.width, size.height]);
  }

  const markers = diagnosticMarkers(source, options.findings ?? []);
  if (markers.length > 0) {
    available.set('diagnostics', [source.width, source.height]);
  }

  const requested = options.cells ?? previewCellLabels.filter((label) => available.has(label));
  const unavailable = requested.filter((label) => !available.has(label));
  const omitted: OmittedPreviewCell[] = [];
  const missing = unavailable.filter((label) => {
    if (label !== 'diagnostics') {
      return true;
    }
    omitted.push({
      label,
      reason: 'no finding marks a place in this image',
    });
    return false;
  });
  if (missing.length > 0) {
    const reasons = missing.map((label) => {
      if (label === 'target') {
        return 'The target cell needs a target size (--target-size WIDTHxHEIGHT).';
      }
      return `There is no ${label} cell: this layout's ${label === 'wide' ? 'width' : 'height'} does not resize.`;
    });
    throw new RangeError(
      `${reasons.join(' ')} Leave ${missing.length === 1 ? 'it' : 'them'} out of the cells.`,
    );
  }
  let labels = previewCellLabels.filter(
    (label) => requested.includes(label) && available.has(label),
  );
  if (labels.length === 0 && omitted.length > 0) {
    labels = previewCellLabels.filter((label) => available.has(label));
  }
  if (labels.length === 0) {
    throw new RangeError('A preview sheet needs at least one cell.');
  }
  // Rows wrap before a cell that would cross the maximum width. The sheet is
  // laid out before anything renders, so an oversized sheet fails at once.
  const cells: PreviewCell[] = [];
  let x = padding;
  let y = padding;
  let rowHeight = 0;
  for (const label of labels) {
    const [width, height] = available.get(label) ?? [0, 0];
    const cellWidth = width * zoom;
    const cellHeight = height * zoom;
    if (x > padding && x + cellWidth + padding > maxWidth) {
      x = padding;
      y += rowHeight + padding;
      rowHeight = 0;
    }
    cells.push({ label, x, y, width: cellWidth, height: cellHeight });
    x += cellWidth + padding;
    rowHeight = Math.max(rowHeight, cellHeight);
  }
  const sheetWidth = Math.max(...cells.map((cell) => cell.x + cell.width + padding));
  const sheetHeight = y + rowHeight + padding;
  if (
    sheetWidth > maximumSheetSide ||
    sheetHeight > maximumSheetSide ||
    sheetWidth * sheetHeight > maximumSheetPixels
  ) {
    throw new RangeError(
      `The preview sheet would be ${sheetWidth}x${sheetHeight}, over the ${maximumSheetSide} px side or ${maximumSheetPixels / 2 ** 20} megapixel limit; lower the zoom or choose fewer cells.`,
    );
  }

  const sheet = checkerboard(sheetWidth, sheetHeight);
  for (const cell of cells) {
    const [width, height] = available.get(cell.label) ?? [0, 0];
    const raster =
      cell.label === 'guides'
        ? outlineContent(tintSegments(source, layout), layout.content)
        : cell.label === 'diagnostics'
          ? renderDiagnostics(source, markers)
          : renderLayout(source, layout, width, height);
    composite(sheet, zoomRaster(raster, zoom), cell.x, cell.y);
  }
  return { raster: sheet, cells, markers, omitted };
}

/** Scales a raster up by a whole number, repeating each pixel. */
function zoomRaster(raster: Raster, zoom: number): Raster {
  if (zoom === 1) {
    return raster;
  }
  const out = createRaster(raster.width * zoom, raster.height * zoom);
  const rowBytes = out.width * 4;
  for (let y = 0; y < raster.height; y += 1) {
    // Build the first output row of this source row, then repeat it.
    const first = y * zoom * rowBytes;
    for (let x = 0; x < raster.width; x += 1) {
      const from = pixelOffset(raster, x, y);
      for (let copy = 0; copy < zoom; copy += 1) {
        out.data.set(raster.data.subarray(from, from + 4), first + (x * zoom + copy) * 4);
      }
    }
    for (let copy = 1; copy < zoom; copy += 1) {
      out.data.copyWithin(first + copy * rowBytes, first, first + rowBytes);
    }
  }
  return out;
}

/** For each output line of one axis, the source line it samples. */
function axisMap(axis: AxisLayout, renderedLength: number, tileCount: 'floor' | 'round'): number[] {
  const flexible = flexibleSegments(axis);
  if (flexible.length === 0) {
    return Array.from({ length: axis.length }, (_, index) => index);
  }
  const flexibleSource = flexible.reduce((sum, segment) => sum + segment.end - segment.start, 0);
  const extra = renderedLength - (axis.length - flexibleSource);
  const map: number[] = [];
  let shared = 0;
  let given = 0;
  for (const segment of axis.segments) {
    const sourceLength = segment.end - segment.start;
    if (segment.kind === 'fixed') {
      for (let index = 0; index < sourceLength; index += 1) {
        map.push(segment.start + index);
      }
      continue;
    }
    shared += sourceLength;
    const boundary = Math.round((extra * shared) / flexibleSource);
    const length = boundary - given;
    given = boundary;
    const count = tileCount === 'round'
      ? Math.round(length / sourceLength)
      : Math.floor(length / sourceLength);
    const tiles = segment.kind === 'tile' ? Math.max(1, count) : 1;
    const tileLength = length / tiles;
    for (let index = 0; index < length; index += 1) {
      const local = (index + 0.5) % tileLength;
      map.push(
        segment.start + Math.min(sourceLength - 1, Math.floor((local * sourceLength) / tileLength)),
      );
    }
  }
  return map;
}

function tintSegments(source: Raster, layout: SliceLayout): Raster {
  const out = createRaster(source.width, source.height);
  out.data.set(source.data);
  const flexibleX = flexibleSegments(layout.x);
  const flexibleY = flexibleSegments(layout.y);
  const inside = (segments: readonly Segment[], position: number): boolean =>
    segments.some((segment) => position >= segment.start && position < segment.end);
  for (let y = 0; y < source.height; y += 1) {
    const inY = inside(flexibleY, y);
    for (let x = 0; x < source.width; x += 1) {
      const inX = inside(flexibleX, x);
      for (let pass = Number(inX) + Number(inY); pass > 0; pass -= 1) {
        blendPixel(out, x, y, tint);
      }
    }
  }
  return out;
}

/** Draws the content box, inside the padding, as a 1 px outline. */
function outlineContent(raster: Raster, padding: SliceInsets | null | undefined): Raster {
  if (padding === null || padding === undefined) {
    return raster;
  }
  const x0 = padding.left;
  const x1 = raster.width - padding.right - 1;
  const y0 = padding.top;
  const y1 = raster.height - padding.bottom - 1;
  if (x1 < x0 || y1 < y0) {
    return raster;
  }
  for (let x = x0; x <= x1; x += 1) {
    raster.data.set(contentOutline, pixelOffset(raster, x, y0));
    raster.data.set(contentOutline, pixelOffset(raster, x, y1));
  }
  for (let y = y0; y <= y1; y += 1) {
    raster.data.set(contentOutline, pixelOffset(raster, x0, y));
    raster.data.set(contentOutline, pixelOffset(raster, x1, y));
  }
  return raster;
}

function checkerboard(width: number, height: number): Raster {
  const out = createRaster(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const light = (Math.floor(x / checkerSize) + Math.floor(y / checkerSize)) % 2 === 0;
      const value = light ? 236 : 204;
      out.data.set([value, value, value, 255], pixelOffset(out, x, y));
    }
  }
  return out;
}

function composite(target: Raster, layer: Raster, left: number, top: number): void {
  for (let y = 0; y < layer.height; y += 1) {
    for (let x = 0; x < layer.width; x += 1) {
      const from = pixelOffset(layer, x, y);
      blendPixel(target, left + x, top + y, [
        layer.data[from] ?? 0,
        layer.data[from + 1] ?? 0,
        layer.data[from + 2] ?? 0,
        layer.data[from + 3] ?? 0,
      ]);
    }
  }
}

function blendPixel(
  target: Raster,
  x: number,
  y: number,
  color: readonly [number, number, number, number],
): void {
  const offset = pixelOffset(target, x, y);
  const alpha = color[3] / 255;
  const baseAlpha = (target.data[offset + 3] ?? 0) / 255;
  const outAlpha = alpha + baseAlpha * (1 - alpha);
  if (outAlpha === 0) {
    return;
  }
  for (let channel = 0; channel < 3; channel += 1) {
    const base = target.data[offset + channel] ?? 0;
    target.data[offset + channel] = Math.round(
      ((color[channel] ?? 0) * alpha + base * baseAlpha * (1 - alpha)) / outAlpha,
    );
  }
  target.data[offset + 3] = Math.round(outAlpha * 255);
}
