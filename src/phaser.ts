import typia from 'typia';

import { inspectRaster, type Finding, type InspectOptions, type InspectReport } from './inspect.js';
import { axisFromSpans, contentLimits, layoutFromInsets, type SliceLayout } from './layout.js';
import { paddingProblem } from './padding.js';
import { cropRaster, type Raster } from './raster.js';
import {
  insetsToScale9Borders,
  scale9BordersToInsets,
  type Scale9Borders,
  type SliceInsets,
} from './slices.js';

export interface PhaserFrameRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PhaserAtlasFrame {
  readonly frame: PhaserFrameRect;
  readonly rotated?: boolean;
  readonly trimmed?: boolean;
  readonly spriteSourceSize?: PhaserFrameRect;
  readonly sourceSize?: { readonly w: number; readonly h: number };
  readonly scale9Borders?: Scale9Borders;
  /**
   * slicewright's own frame data, which Phaser keeps in `frame.customData`.
   * `shape: 'three-vertical'` marks zero side insets as a fixed width rather
   * than a full-width stretch span, which `scale9Borders` alone cannot say.
   */
  readonly slicewright?: {
    readonly shape?: 'three-vertical';
    /** Where content sits inside the frame, in frame pixels from each edge. */
    readonly contentPadding?: SliceInsets;
    /**
     * Axes that repeat instead of stretching. Phaser takes tiling only as
     * NineSlice constructor arguments, so this records what to pass.
     */
    readonly tile?: { readonly x: boolean; readonly y: boolean };
  };
}

/** slicewright's frame data, as `createSingleFrameAtlas` and packing write it. */
export type SlicewrightFrameData = NonNullable<PhaserAtlasFrame['slicewright']>;

export interface PhaserAtlasMeta {
  readonly image?: string;
  readonly size?: { readonly w: number; readonly h: number };
  readonly scale?: string | number;
}

/** TexturePacker "Phaser (JSONHash)". */
export interface PhaserJsonHashAtlas {
  readonly frames: Readonly<Record<string, PhaserAtlasFrame>>;
  readonly meta?: PhaserAtlasMeta;
}

/** TexturePacker "Phaser (JSONArray)". */
export interface PhaserJsonArrayAtlas {
  readonly frames: ReadonlyArray<PhaserAtlasFrame & { readonly filename: string }>;
  readonly meta?: PhaserAtlasMeta;
}

export type PhaserAtlas = PhaserJsonHashAtlas | PhaserJsonArrayAtlas;

export interface AtlasFrameReport {
  readonly name: string;
  readonly ok: boolean;
  readonly findings: readonly Finding[];
  readonly inspection?: InspectReport;
}

export interface AtlasReport {
  readonly ok: boolean;
  readonly format: 'hash' | 'array';
  readonly frames: readonly AtlasFrameReport[];
  readonly findings: readonly Finding[];
}

/**
 * Writes a one-frame JSON Hash atlas so a single image loads with
 * `this.load.atlas(key, image, json)`. Supplying insets makes it a NineSlice frame.
 *
 * @evidence docs/spec.md#phaser-scale9borders Writes an untrimmed, unrotated JSON Hash frame with scale9Borders when insets are supplied.
 * @evidenceReview docs/spec.md#phaser-scale9borders #257e889 Compared the sliced bubble frame with the committed atlas and checked that the plain tail omits slice metadata.
 */
export function createSingleFrameAtlas(
  name: string,
  image: string,
  width: number,
  height: number,
  insets?: SliceInsets,
  extra: SlicewrightFrameData = {},
): PhaserJsonHashAtlas {
  const rect = { x: 0, y: 0, w: width, h: height };
  const data = {
    ...(extra.shape === undefined ? {} : { shape: extra.shape }),
    ...(extra.contentPadding === undefined ? {} : { contentPadding: extra.contentPadding }),
    ...(extra.tile === undefined || (!extra.tile.x && !extra.tile.y) ? {} : { tile: extra.tile }),
  };
  return {
    frames: {
      [name]: {
        frame: rect,
        rotated: false,
        trimmed: false,
        spriteSourceSize: rect,
        sourceSize: { w: width, h: height },
        ...(insets === undefined ? {} : { scale9Borders: insetsToScale9Borders(insets, width, height) }),
        ...(insets !== undefined && Object.keys(data).length > 0 ? { slicewright: data } : {}),
      },
    },
    meta: { image, size: { w: width, h: height }, scale: '1' },
  };
}

/**
 * Validates the atlas shape, then checks every frame with scale9Borders, or
 * only `frameName`, against the atlas image.
 *
 * @evidence docs/spec.md#atlas-frames Rejects trimmed frames and out-of-frame borders, warns on rotation, and inspects each frame with its borders.
 * @evidenceReview docs/spec.md#atlas-frames #0dc6d1b Checked this code against the section line by line and ran checksAtlasFrames green with pnpm test.
 */
export function inspectAtlas(
  json: unknown,
  image: Raster,
  options: InspectOptions,
  frameName?: string,
): AtlasReport {
  const { atlas, format, entries } = readAtlas(json);
  const findings: Finding[] = [];

  if (
    atlas.meta?.size !== undefined &&
    (atlas.meta.size.w !== image.width || atlas.meta.size.h !== image.height)
  ) {
    findings.push({
      code: 'atlas.size-mismatch',
      severity: 'warning',
      message: `meta.size is ${atlas.meta.size.w}x${atlas.meta.size.h} but the image is ${image.width}x${image.height}.`,
    });
  }

  const selected = entries.filter(([name, frame]) =>
    frameName === undefined ? frame.scale9Borders !== undefined : name === frameName,
  );
  if (frameName !== undefined && selected.length === 0) {
    findings.push({
      code: 'atlas.frame-missing',
      severity: 'error',
      message: missingAtlasFrameMessage(
        frameName,
        entries.map(([key]) => key),
      ),
    });
  }
  if (frameName === undefined && selected.length === 0) {
    findings.push({
      code: 'atlas.no-slices',
      severity: 'info',
      message: 'No frame carries scale9Borders.',
    });
  }

  const frames = selected.map(([name, frame]) => inspectFrame(name, frame, image, options));
  return {
    ok:
      !findings.some((finding) => finding.severity === 'error') &&
      frames.every((frame) => frame.ok),
    format,
    frames,
    findings,
  };
}

/** Validates a Phaser JSON Hash or JSON Array atlas and lists its frames by name. */
export function readAtlas(json: unknown): {
  readonly atlas: PhaserAtlas;
  readonly format: 'hash' | 'array';
  readonly entries: ReadonlyArray<readonly [string, PhaserAtlasFrame]>;
} {
  const atlas = typia.assert<PhaserAtlas>(json);
  return Array.isArray(atlas.frames)
    ? {
        atlas,
        format: 'array',
        entries: (atlas as PhaserJsonArrayAtlas).frames.map((frame) => [frame.filename, frame]),
      }
    : { atlas, format: 'hash', entries: Object.entries((atlas as PhaserJsonHashAtlas).frames) };
}

/**
 * The slice shape a frame's borders and marker describe: borders spanning the
 * full height are Phaser's three-slice; a fixed width needs the explicit
 * marker, because full-width borders alone are an ordinary nine-slice.
 */
export function frameShape(frame: PhaserAtlasFrame): 'nine' | 'three' | 'three-vertical' {
  const borders = frame.scale9Borders;
  if (borders !== undefined && borders.y === 0 && borders.h === frame.frame.h) {
    return 'three';
  }
  return frame.slicewright?.shape === 'three-vertical' ? 'three-vertical' : 'nine';
}

/**
 * The layout a frame records: its borders as insets, its shape, and the
 * tiling and content padding in its slicewright data. Undefined when the
 * frame has no `scale9Borders`; call it only on borders that fit the frame.
 */
export function frameLayout(frame: PhaserAtlasFrame): SliceLayout | undefined {
  const borders = frame.scale9Borders;
  if (borders === undefined) {
    return undefined;
  }
  const { w, h } = frame.frame;
  const data = frame.slicewright;
  return layoutFromInsets(scale9BordersToInsets(borders, w, h), w, h, {
    shape: frameShape(frame),
    tile: { x: data?.tile?.x === true, y: data?.tile?.y === true },
    ...(data?.contentPadding === undefined ? {} : { content: data.contentPadding }),
  });
}

function inspectFrame(
  name: string,
  frame: PhaserAtlasFrame,
  image: Raster,
  options: InspectOptions,
): AtlasFrameReport {
  const findings: Finding[] = [];
  const { x, y, w, h } = frame.frame;
  if (frame.trimmed === true) {
    findings.push({
      code: 'atlas.trimmed',
      severity: 'error',
      message: 'Phaser NineSlice does not support trimmed frames; disable trimming for this sprite.',
    });
  }
  if (frame.rotated === true) {
    findings.push({
      code: 'atlas.rotated',
      severity: 'warning',
      message: 'Rotated atlas frames are not a tested NineSlice input; disable rotation for this sprite.',
    });
  }
  const rectProblem = frameRectProblem(frame.frame, image);
  if (rectProblem !== undefined) {
    return { name, ok: false, findings: [...findings, rectProblem] };
  }
  const borders = frame.scale9Borders;
  if (borders === undefined) {
    findings.push({
      code: 'atlas.no-borders',
      severity: 'error',
      message: 'The frame has no scale9Borders.',
    });
    return { name, ok: false, findings };
  }
  const sliceProblem = frameSliceProblem(frame, borders);
  if (sliceProblem !== undefined) {
    return { name, ok: false, findings: [...findings, sliceProblem] };
  }
  const inspection = inspectRaster(cropRaster(image, { x, y, width: w, height: h }), {
    ...options,
    insets: scale9BordersToInsets(borders, w, h),
    // Recorded tiling is checked for seams like tiling asked for on the command line.
    tile: {
      x: options.tile.x || frame.slicewright?.tile?.x === true,
      y: options.tile.y || frame.slicewright?.tile?.y === true,
    },
    mode: frameShape(frame),
  });
  return {
    name,
    ok: inspection.ok && !findings.some((finding) => finding.severity === 'error'),
    findings,
    inspection,
  };
}

function frameRectProblem(rect: PhaserFrameRect, image: Raster): Finding | undefined {
  const { x, y, w, h } = rect;
  // A fractional rectangle would crop at shifted byte offsets.
  const invalid = ![x, y, w, h].every(Number.isInteger) || w <= 0 || h <= 0;
  if (invalid || x < 0 || y < 0 || x + w > image.width || y + h > image.height) {
    return {
      code: 'atlas.frame-outside-image',
      severity: 'error',
      message: invalid
        ? `Frame ${w}x${h}+${x}+${y} must be a positive whole-pixel rectangle.`
        : `Frame ${w}x${h}+${x}+${y} lies outside the ${image.width}x${image.height} image.`,
    };
  }
  return undefined;
}

function frameSliceProblem(frame: PhaserAtlasFrame, borders: Scale9Borders): Finding | undefined {
  const { w, h } = frame.frame;
  if (
    ![borders.x, borders.y, borders.w, borders.h].every(Number.isInteger) ||
    borders.x < 0 || borders.y < 0 || borders.w <= 0 || borders.h <= 0 ||
    borders.x + borders.w > w || borders.y + borders.h > h
  ) {
    return {
      code: 'atlas.borders-outside-frame',
      severity: 'error',
      message: `scale9Borders ${JSON.stringify(borders)} must lie inside the ${w}x${h} frame with a positive whole-pixel size.`,
    };
  }
  const padding = frame.slicewright?.contentPadding;
  // Padding must also stay within the fixed segments that scale9Borders leaves.
  const fixedEdges = contentLimits(
    layoutFromInsets(scale9BordersToInsets(borders, w, h), w, h, { shape: frameShape(frame) }),
  );
  const paddingIssue =
    padding === undefined
      ? undefined
      : (paddingProblem(padding, w, h) ??
        (['left', 'right', 'top', 'bottom'] as const)
          .filter((side) => padding[side] > fixedEdges[side])
          .map(
            (side) =>
              `${side} content padding ${padding[side]} reaches past the fixed ${fixedEdges[side]} px that scale9Borders leaves at that edge.`,
          )[0]);
  if (paddingIssue !== undefined) {
    return { code: 'atlas.padding-invalid', severity: 'error', message: paddingIssue };
  }
  if (frame.slicewright?.shape === 'three-vertical' && !(borders.x === 0 && borders.w === w)) {
    return {
      code: 'atlas.marker-mismatch',
      severity: 'error',
      message:
        'The frame is marked as a vertical three-slice but its scale9Borders do not span the full width, so Phaser renders it as a nine-slice.',
    };
  }
  return undefined;
}

/** How many atlas frame names a missing-frame error lists before truncating. */
const listedMissingFrameNames = 8;

/** Quotes a frame name for display on one line, including controls JSON leaves literal. */
function quoteFrameName(name: string): string {
  return JSON.stringify(name).replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, (character) =>
    `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/**
 * Names a missing atlas frame and lists the frames that are present, truncated
 * when the atlas is large.
 *
 * @evidence docs/spec.md#atlas-frame-previews Names the missing frame and lists available frame names, truncated when the list is long.
 * @evidenceReview docs/spec.md#atlas-frame-previews #683bd26 Checked first-seen order, distinct counts and quoting for both the requested name and the eight displayed names.
 */
export function missingAtlasFrameMessage(name: string, frameNames: readonly string[]): string {
  const unique = [...new Set(frameNames)];
  const message = `Frame ${quoteFrameName(name)} is not in the atlas.`;
  if (unique.length === 0) {
    return message;
  }
  const shown = unique.slice(0, listedMissingFrameNames).map(quoteFrameName);
  const extra = unique.length - shown.length;
  const list = extra > 0 ? `${shown.join(', ')}, and ${extra} more` : shown.join(', ');
  return `${message} Available: ${list}.`;
}

/**
 * @evidence docs/spec.md#atlas-frame-previews Selects a single named Phaser frame, checks its rectangle and metadata, and returns its local pixels and recorded layout.
 * @evidenceReview docs/spec.md#atlas-frame-previews #683bd26 Checked that frame selection uses raw names and each error formats its displayed name separately.
 */
export function previewAtlasFrame(
  json: unknown,
  name: string,
  image: Raster,
): { raster: Raster; layout: SliceLayout } {
  const entries = readAtlas(json).entries;
  const matches = entries.filter(([key]) => key === name);
  const frame = matches[0]?.[1];
  if (frame === undefined) {
    throw new RangeError(
      missingAtlasFrameMessage(
        name,
        entries.map(([key]) => key),
      ),
    );
  }
  if (matches.length > 1) {
    throw new RangeError(`Frame ${quoteFrameName(name)} occurs more than once in the atlas.`);
  }
  if (frame.trimmed === true || frame.rotated === true) {
    throw new RangeError(
      `Frame ${quoteFrameName(name)} is ${frame.trimmed === true ? 'trimmed' : 'rotated'}. Repack it untrimmed and unrotated to preview it.`,
    );
  }
  const issue = frameRectProblem(frame.frame, image) ??
    (frame.scale9Borders === undefined ? undefined : frameSliceProblem(frame, frame.scale9Borders));
  if (issue !== undefined) {
    throw new RangeError(`Frame ${quoteFrameName(name)}: ${issue.message}`);
  }
  const { x, y, w, h } = frame.frame;
  return {
    raster: cropRaster(image, { x, y, width: w, height: h }),
    layout: frameLayout(frame) ?? { x: axisFromSpans(w, []), y: axisFromSpans(h, []) },
  };
}
