#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hasPngSignature } from 'fast-png';
import { cli, define, type CommandContext, type Plugin } from 'gunshi';
import { getAgentProfile } from 'gunshi/agent';
import { renderUsage } from 'gunshi/renderer';
import completion from '@gunshi/plugin-completion';

import { agentMode, conciseHelp, plain } from './agent-mode.js';
import { writeBrowserReportHtml } from './browser-report.js';
import { aliasedValue, joinNegativeNumbers } from './argv.js';
import { completeUsageProblem, completionConfig, completionShells } from './completion.js';
import { tidyUsage } from './help.js';
import { describeCommands, exitCodeMeanings, type ExitCode } from './command-catalog.js';
import {
  didYouMean,
  friendlyCliErrors,
  InvalidJsonError,
  missingFile,
  parseJsonFile,
} from './friendly-errors.js';
import { defaultChromaOptions, removeChroma } from './chroma.js';
import { compareSet, defaultCompareSlack } from './compare.js';
import {
  defaultInspectOptions,
  inspectRaster,
  type Finding,
  type InspectOptions,
  type InspectReport,
} from './inspect.js';
import { contentBounds } from './detect.js';
import { normalizeRaster } from './normalize.js';
import { outlineThickness } from './outline.js';
import { layoutShape, readLayoutJson, type SliceLayout } from './layout.js';
import { buildPack } from './pack-files.js';
import { loadBuildManifest, relativeBuildReport, runBuild, type BuildManifest } from './build.js';
import { watchBuild, watchRuns, type WatchRun, type WatchStatus } from './watch.js';
import { defaultPackOptions } from './pack.js';
import { inspectAtlas, previewAtlasFrame } from './phaser.js';
import { inspectAsepriteSlices, isAsepriteSheet } from './aseprite.js';
import { decodePng, encodePng } from './png.js';
import { overwrittenInput, relativeUrl, writeOutputFile } from './output-paths.js';
import { buildPromptPlan, promptBackgrounds, uiKinds } from './prompt.js';
import { cropRaster, parseDisplaySize, type Raster } from './raster.js';
import {
  defaultPreviewMaxWidth,
  previewCellLabels,
  renderPreviewSheet,
  type PreviewCellLabel,
  type PreviewOptions,
} from './render.js';
import { resizeRaster, targetSize } from './resize.js';
import { parseBorders, parseInsets, scale9BordersToInsets, type SliceInsets } from './slices.js';
import { correctPromptPlan, promptCorrections, readFindingsReport } from './prompt-corrections.js';
import { exportForTarget, findTarget, sliceTargets } from './targets/index.js';

/** Exit codes: 0 ok, 1 error findings, 2 usage or input failure. */
const findingsFailed = 1;
const usageFailed = 2;

const matchArgs = {
  tolerance: {
    type: 'number',
    default: defaultInspectOptions.tolerance,
    description: 'Largest premultiplied channel difference, 0-255, that still matches',
  },
  'outlier-ratio': {
    type: 'number',
    default: defaultInspectOptions.outlierRatio,
    description: 'Fraction of pixels per line allowed to exceed the tolerance',
  },
  noise: {
    type: 'enum',
    choices: ['auto', 'off'],
    default: 'auto',
    description: 'auto raises the tolerance to the noise floor of generated art',
  },
} as const;

const sliceArgs = {
  insets: {
    type: 'string',
    description: 'Give insets instead of detecting them: l,r,t,b or h,v or n',
  },
  borders: {
    type: 'string',
    description: 'Give Phaser scale9Borders x,y,w,h instead of insets',
  },
  mode: {
    type: 'enum',
    choices: ['auto', 'nine', 'three', 'three-vertical'],
    default: 'auto',
    description: 'Slice mode: three keeps the height, three-vertical keeps the width',
  },
  padding: {
    type: 'string',
    description: 'Give content padding instead of detecting it: l,r,t,b or h,v or n',
  },
  regions: {
    type: 'enum',
    choices: ['single', 'multi'],
    default: 'single',
    description: 'multi keeps every long stretch run on an axis, around fixed detail',
  },
  tile: {
    type: 'enum',
    choices: ['x', 'y', 'xy'],
    description: 'Treat these axes as tiled instead of stretched',
  },
  layout: {
    type: 'string',
    description: 'Verify this SliceLayout JSON, or a report with a layout such as normalize prints, instead of detecting',
  },
  'pixel-art': {
    type: 'boolean',
    description: 'Find the grid of upscaled pixel art and report detail off the grid',
  },
  'pixel-scale': {
    type: 'number',
    description: 'Image pixels per art pixel when known, for flat art with too few edges to tell; implies --pixel-art',
  },
  ...matchArgs,
} as const;

const sizeArgs = {
  width: { type: 'number', description: 'Target width in pixels' },
  height: { type: 'number', description: 'Target height in pixels' },
  scale: { type: 'number', description: 'Target scale instead of a size' },
  filter: {
    type: 'enum',
    choices: ['area', 'nearest'],
    default: 'area',
    description: 'area for painted art, nearest for pixel art',
  },
} as const;

const chromaKeyChoices = ['auto', 'green', 'magenta'] as const;

const image = { type: 'positional', description: 'PNG image' } as const;

interface SliceValues {
  readonly regions: string;
  readonly padding?: string | undefined;
  readonly insets?: string | undefined;
  readonly borders?: string | undefined;
  readonly mode: string;
  readonly tile?: string | undefined;
  readonly tolerance: number;
  readonly 'outlier-ratio': number;
  readonly noise: string;
  readonly 'pixel-art'?: boolean | undefined;
  readonly 'pixel-scale'?: number | undefined;
  readonly layout?: string | undefined;
}

const prompt = define({
  name: 'prompt',
  description: 'Plan a generation prompt for stretchable UI art',
  examples: `# Plan a prompt, then one that corrects the last attempt's findings
slicewright prompt --kind panel --style "hand-painted fantasy wood"
slicewright prompt --kind panel --style "hand-painted fantasy wood" --from report.json`,
  args: {
    // Checked in run, so a missing one gets a clear message even with --from.
    kind: { type: 'enum', choices: uiKinds, description: `UI element kind: ${uiKinds.join(', ')}` },
    style: { type: 'string', description: "Art direction in the user's words" },
    background: {
      type: 'enum',
      choices: promptBackgrounds,
      default: 'transparent',
      description: 'Background the generator should paint',
    },
    'pixel-art': { type: 'boolean', description: 'Ask for crisp pixel art' },
    from: {
      type: 'string',
      description: 'Report JSON of the last attempt; adds a correction for each finding',
    },
    piece: { type: 'string', description: 'With a build report for --from, the piece to correct' },
  },
  run: (ctx) => {
    const { kind, style, background } = ctx.values;
    if (kind === undefined || style === undefined) {
      // Name only what is missing; the kinds are listed only when --kind is.
      const needs = [
        ...(kind === undefined ? [`--kind, the kind of element (${uiKinds.join(', ')})`] : []),
        ...(style === undefined ? ["--style, the art direction in the user's words"] : []),
      ].join(', and ');
      throw new UsageError(
        ctx.values.from === undefined
          ? `prompt needs ${needs}.`
          : `prompt needs ${needs}, also with --from: the correction is added to a new plan of that kind and style.`,
      );
    }
    const plan = buildPromptPlan({
      kind,
      style,
      background,
      pixelArt: ctx.values['pixel-art'] === true,
    });
    if (ctx.values.from === undefined) {
      if (ctx.values.piece !== undefined) {
        throw new UsageError('--piece picks a piece of the --from build report.');
      }
      print(plan);
      return;
    }
    const report = readFindingsReport(
      parseJsonFile(readFileSync(ctx.values.from, 'utf8'), `--from ${ctx.values.from}`),
      ctx.values.piece,
    );
    print(correctPromptPlan(plan, promptCorrections(report)));
  },
});

const displaySizeArg = {
  type: 'string',
  description: 'Check the requested display size in pixels (WIDTHxHEIGHT) against the slice layout',
} as const;

const inspectTargetSizeArg = {
  ...displaySizeArg,
  description:
    'Check the requested display size in pixels (WIDTHxHEIGHT) against the slice layout; a mismatch is a size.target-mismatch error (exit 1)',
} as const;

const previewTargetSizeArg = {
  ...displaySizeArg,
  description:
    'Check the requested display size in pixels (WIDTHxHEIGHT) against the slice layout; a mismatch is reported in the JSON and the sheet is still written (exit 0). Use inspect to fail the run',
} as const;

const inspect = define({
  name: 'inspect',
  description: 'Detect or check slice insets and report what breaks when stretched',
  examples: `slicewright inspect panel.png
slicewright inspect bar.png --mode three
slicewright inspect panel.png --insets 12,12,10,10
slicewright inspect panel.png --target-size 160x48`,
  args: {
    input: image,
    'target-size': inspectTargetSizeArg,
    watch: {
      type: 'boolean',
      description: 'Inspect again when the image or --layout file changes. Print one JSON line per run.',
    },
    ...sliceArgs,
  },
  run: async (ctx) => {
    const target = parseTargetSize(ctx.values['target-size']);
    const once = (): WatchRun => {
      const raster = readPng(ctx.values.input);
      const report = inspectRaster(raster, { ...inspectOptions(ctx.values, raster), ...target });
      return { status: report.ok ? 'ok' : 'failed', value: { image: ctx.values.input, ...report } };
    };
    if (ctx.values.watch !== true) {
      const result = once();
      print(result.value);
      failOnErrors(result.status === 'ok');
      return;
    }
    const input = ctx.values.input;
    if (input === undefined) {
      throw new UsageError('Missing the image path.');
    }
    const inputs = ctx.values.layout === undefined ? [input] : [input, ctx.values.layout];
    await watchInputs(inputs, { image: input }, (record) => {
      record(inputs);
      return once();
    });
  },
});

const compare = define({
  name: 'compare',
  description: 'Check that the states of one element, or the pieces of a matching set, agree',
  examples: `slicewright compare button-normal.png button-hover.png button-pressed.png
slicewright compare dialog.png button.png bar.png --kind set`,
  args: {
    inputs: {
      type: 'positional',
      multiple: true,
      required: true,
      description: 'Two or more PNGs: states such as normal, hover, pressed, or a set such as dialog, button, bar',
    },
    kind: {
      type: 'enum',
      choices: ['states', 'set'],
      default: 'states',
      description: 'states share one size and slices; a set only shares its line weight (also --as)',
    },
    as: {
      type: 'enum',
      choices: ['states', 'set'],
      description: 'Same as --kind: compare the PNGs as states or as a set',
    },
    slack: {
      type: 'number',
      default: defaultCompareSlack,
      description: 'Pixels insets and content padding may differ by between states',
    },
    mode: sliceArgs.mode,
    tile: sliceArgs.tile,
    ...matchArgs,
  },
  run: (ctx) => {
    const inputs = ctx.values.inputs;
    if (inputs.length < 2) {
      throw new UsageError('compare needs at least two PNGs.');
    }
    const slack = ctx.values.slack;
    if (!Number.isInteger(slack) || slack < 0) {
      throw new UsageError('--slack must be a whole, non-negative number of pixels.');
    }
    // Aliases such as button.png and ./button.png read the same file.
    const files = inputs.map((path) => {
      try {
        return realpathSync(path);
      } catch {
        return resolve(path);
      }
    });
    if (new Set(files).size !== files.length) {
      throw new UsageError('compare needs each PNG once.');
    }
    const stems = inputs.map((path) => basename(path).replace(/\.png$/i, ''));
    // Findings name pieces by file name; repeated file names fall back to the paths.
    const names = new Set(stems).size === stems.length ? stems : inputs;
    const report = compareSet(
      inputs.map((path, index) => ({ name: names[index] ?? path, raster: readPng(path) })),
      {
        kind: aliasedValue<string>(ctx, 'kind', 'as') === 'set' ? 'set' : 'states',
        slack,
        inspect: inspectOptions(
          {
            ...ctx.values,
            regions: 'single',
            insets: undefined,
            borders: undefined,
            padding: undefined,
          },
          undefined,
        ),
      },
    );
    print({ inputs, ...report });
    failOnErrors(report.ok);
  },
});

const preview = define({
  name: 'preview',
  description: 'Render the art at several stretched sizes on one PNG',
  examples: `slicewright preview panel.png --out previews/panel-sheet.png
slicewright preview bar.png --out previews/bar-sheet.png --mode three --zoom 2
slicewright preview buttons.json --frame btn-hover --cells diagnostics --out previews/hover.png`,
  args: {
    input: { type: 'positional', description: 'PNG image or Phaser atlas JSON with --frame' },
    frame: { type: 'string', description: 'Preview this named frame from a Phaser atlas' },
    image: { type: 'string', description: 'Atlas texture for --frame, defaults to meta.image' },
    out: { type: 'string', required: true, description: 'Preview sheet PNG to write' },
    'target-size': previewTargetSizeArg,
    cells: {
      type: 'string',
      description: `Cells to show, comma-separated: ${previewCellLabels.join(', ')}. target needs --target-size WIDTHxHEIGHT. diagnostics is included when a finding marks a place; otherwise it is left out and the reason is reported`,
    },
    zoom: {
      type: 'number',
      default: 1,
      description: 'Scale every cell by this whole number (1-8), nearest-neighbor',
    },
    'max-width': {
      type: 'number',
      default: defaultPreviewMaxWidth,
      description: 'Wrap cells to a new row past this sheet width',
    },
    watch: {
      type: 'boolean',
      description: 'Render again when the image, atlas or --layout file changes. Print one JSON line per run.',
    },
    ...sliceArgs,
  },
  run: async (ctx) => {
    const options = previewOptions(ctx.values);
    const target = parseTargetSize(ctx.values['target-size']);
    if (options.cells?.includes('target') && target.targetSize === undefined) {
      throw new UsageError('Use --target-size WIDTHxHEIGHT with --cells target.');
    }
    const { input, frame, image: texture, layout } = ctx.values;
    if (input === undefined) {
      throw new UsageError('Missing the input path.');
    }
    if (frame === undefined && texture !== undefined) {
      throw new UsageError('Use --image with --frame <name> to preview a named atlas frame.');
    }
    const inputs = layout === undefined ? [input] : [input, layout];
    const once = (record?: (files: readonly string[]) => void): WatchRun => {
      const source = readPreviewSource(input, frame, texture, inputs, record);
      const { raster } = source;
      const settings = inspectOptions(ctx.values, raster);
      const explicitGeometry = settings.layout !== undefined ||
        settings.insets !== undefined ||
        settings.mode !== 'auto' ||
        settings.regions === 'multi' ||
        ctx.values.tile !== undefined;
      const report = inspectRaster(raster, {
        ...settings,
        ...target,
        ...(source.layout !== undefined && !explicitGeometry ? { layout: source.layout } : {}),
      });
      const sheet = renderPreviewSheet(raster, report.layout, {
        ...options,
        ...target,
        findings: report.findings,
      });
      if (frame !== undefined) {
        const clash = overwrittenInput(ctx.values.out, [...inputs, source.image]);
        if (clash !== undefined) {
          throw new UsageError(
            `--out ${ctx.values.out} would overwrite preview input ${clash}. Choose a different sheet path.`,
          );
        }
      }
      writeOutputFile(ctx.values.out, encodePng(sheet.raster));
      return {
        // A preview is written whatever the findings, so only an error fails it.
        status: 'ok',
        value: {
          image: source.image,
          ...(frame === undefined ? {} : { atlas: input, frame }),
          sheet: ctx.values.out,
          cells: sheet.cells,
          diagnostics: sheet.markers.map((marker) => ({
            code: marker.code,
            kind: marker.kind,
            count: marker.rects.length,
          })),
          ...(sheet.omitted.length === 0 ? {} : { omitted: sheet.omitted }),
          ...(!explicitGeometry && source.layout !== undefined && layoutShape(source.layout) === 'fixed'
            ? {
                ok: report.ok,
                mode: 'fixed',
                minSize: report.minSize,
                targetSize: report.targetSize,
                findings: report.findings,
              }
            : summary(report)),
        },
      };
    };
    if (ctx.values.watch !== true) {
      print(once().value);
      return;
    }
    await watchInputs(
      texture === undefined ? inputs : [...inputs, texture],
      frame === undefined ? { image: input } : { atlas: input, frame },
      once,
    );
  },
});

/** Each watched run resolves the atlas texture again and inspects the selected frame's pixels. */
function readPreviewSource(
  input: string,
  frame: string | undefined,
  texture: string | undefined,
  inputs: readonly string[],
  record?: (files: readonly string[]) => void,
): { image: string; raster: Raster; layout?: SliceLayout } {
  if (frame === undefined) {
    record?.(inputs);
    const bytes = readFileSync(input);
    if (/\.json$/i.test(input) && !hasPngSignature(bytes)) {
      throw new UsageError('Use --frame <name> to preview a named frame from an atlas JSON.');
    }
    return { image: input, raster: decodePng(bytes) };
  }
  const bytes = readFileSync(input);
  if (hasPngSignature(bytes)) {
    throw new UsageError('--frame takes an atlas JSON input. Pass the texture PNG with --image.');
  }
  const json = parseJsonFile(bytes.toString('utf8'), input);
  if (isAsepriteSheet(json)) {
    throw new UsageError(
      'Preview --frame takes a Phaser atlas. Inspect Aseprite slices with atlas --slice.',
    );
  }
  const imagePath = atlasTexturePath(input, json, texture, (path) => record?.([...inputs, path]));
  return { image: imagePath, ...previewAtlasFrame(json, frame, readPng(imagePath)) };
}

const frame = define({
  name: 'frame',
  description: 'Write a one-frame Phaser JSON Hash atlas with scale9Borders',
  examples: `slicewright frame panel.png --name panel --out ui/panel.json`,
  args: {
    input: image,
    name: { type: 'string', required: true, description: 'Frame name' },
    out: { type: 'string', description: 'Atlas JSON to write; printed when omitted' },
    'image-ref': {
      type: 'string',
      description: 'How the atlas refers to the image; defaults to its path from the atlas',
    },
    ...sliceArgs,
  },
  run: (ctx) => {
    const { input, name, out } = ctx.values;
    const raster = readPng(input);
    const report = inspectRaster(raster, inspectOptions(ctx.values, raster));
    const phaser = phaserAtlas({
      name,
      imagePath: input,
      imageRef: ctx.values['image-ref'],
      atlasPath: out,
      raster,
      layout: report.layout,
    });
    print({
      image: input,
      atlas: phaser.atlas,
      atlasFindings: phaser.findings,
      ...summary(report),
    });
    failOnErrors(report.ok && phaser.ok);
  },
});

const atlas = define({
  name: 'atlas',
  description:
    'Check the nine-slice frames of a Phaser JSON Hash or JSON Array atlas, or the slices of an Aseprite sheet',
  examples: `slicewright atlas ui/panel.json
slicewright atlas sheet.json --slice dialog`,
  args: {
    input: { type: 'positional', description: 'Atlas JSON' },
    image: { type: 'string', description: 'Atlas image; defaults to meta.image' },
    frame: { type: 'string', description: 'Check only this frame' },
    slice: { type: 'string', description: 'Check only this Aseprite slice' },
    ...matchArgs,
  },
  run: (ctx) => {
    const path = ctx.values.input;
    const json = parseJsonFile(readFileSync(path, 'utf8'), path);
    // Shown as the atlas path was given, like every other command's paths.
    const imagePath = atlasTexturePath(path, json, ctx.values.image);
    if (isAsepriteSheet(json)) {
      if (ctx.values.frame !== undefined) {
        throw new UsageError('--frame checks a Phaser atlas; pick an Aseprite slice with --slice.');
      }
      const report = inspectAsepriteSlices(
        json,
        readPng(imagePath),
        matchOptions(ctx.values),
        ctx.values.slice,
      );
      print({ atlas: path, image: imagePath, ...report });
      failOnErrors(report.ok);
      return;
    }
    if (ctx.values.slice !== undefined) {
      throw new UsageError('--slice checks an Aseprite sheet; pick a Phaser frame with --frame.');
    }
    const report = inspectAtlas(
      json,
      readPng(imagePath),
      matchOptions(ctx.values),
      ctx.values.frame,
    );
    print({ atlas: path, image: imagePath, ...report });
    failOnErrors(report.ok);
  },
});

const key = define({
  name: 'key',
  description: 'Remove a green or magenta background and despill the edge',
  examples: `slicewright key generated.png --out keyed.png
slicewright key generated.png --out keyed.png --key magenta`,
  args: {
    input: image,
    out: { type: 'string', required: true, description: 'Keyed PNG to write' },
    key: {
      type: 'enum',
      choices: chromaKeyChoices,
      default: 'auto',
      description: 'Key color; auto reads the image border',
    },
    keep: {
      type: 'number',
      default: defaultChromaOptions.keep,
      description: 'Key dominance at or below this stays opaque (also --keep-below)',
    },
    'keep-below': { type: 'number', description: 'Same as --keep' },
    drop: {
      type: 'number',
      default: defaultChromaOptions.drop,
      description: 'Key dominance at or above this is cleared (also --drop-above)',
    },
    'drop-above': { type: 'number', description: 'Same as --drop' },
    'despill-radius': {
      type: 'number',
      default: defaultChromaOptions.despillRadius,
      description: 'Despill pixels this close to transparency',
    },
  },
  run: (ctx) => {
    const keep = aliasedValue<number>(ctx, 'keep', 'keep-below');
    const drop = aliasedValue<number>(ctx, 'drop', 'drop-above');
    // Name the thresholds as they were typed.
    // Name each flag as it was typed; one not typed follows the other's naming.
    const longNames =
      ctx.explicit['keep-below'] === true ||
      (ctx.explicit['drop-above'] === true && ctx.explicit.keep !== true);
    const keepFlag =
      ctx.explicit['keep-below'] === true || (longNames && ctx.explicit.keep !== true) ? '--keep-below' : '--keep';
    const dropFlag =
      ctx.explicit['drop-above'] === true || (longNames && ctx.explicit.drop !== true) ? '--drop-above' : '--drop';
    if (!(keep >= 0 && drop > keep && drop <= 255)) {
      throw new UsageError(
        `${keepFlag} must be at least 0 and below ${dropFlag}, and ${dropFlag} at most 255; got ${keepFlag} ${keep} and ${dropFlag} ${drop}.`,
      );
    }
    const result = removeChroma(readPng(ctx.values.input), {
      key: ctx.values.key,
      keep,
      drop,
      despillRadius: ctx.values['despill-radius'],
    });
    writeOutputFile(ctx.values.out, encodePng(result.raster));
    const { raster: _raster, ...stats } = result;
    print({ image: ctx.values.input, out: ctx.values.out, ...stats });
  },
});

const resize = define({
  name: 'resize',
  description: 'Resize art to its in-game size',
  examples: `slicewright resize keyed.png --out ui/panel.png --width 480 --crop
slicewright resize tail.png --out ui/tail.png --match-outline ui/bubble.png`,
  args: {
    input: image,
    out: { type: 'string', required: true, description: 'Resized PNG to write' },
    crop: { type: 'boolean', description: 'Crop transparent margins first' },
    'match-outline': {
      type: 'string',
      description: "Scale so the outline is as thick as this PNG's (a bubble body for its tail)",
    },
    ...sizeArgs,
  },
  run: (ctx) => {
    const source = readPng(ctx.values.input);
    const crop = ctx.values.crop === true;
    const bounds = crop ? contentBounds(source, 8) : undefined;
    if (crop && bounds === undefined) {
      throw new UsageError(`${ctx.values.input} has nothing visible to crop.`);
    }
    const raster = bounds === undefined ? source : cropRaster(source, bounds);
    const reference = ctx.values['match-outline'];
    let outline: { readonly reference: number; readonly piece: number } | undefined;
    let request = sizeRequest(ctx.values);
    if (reference !== undefined) {
      if (Object.keys(request).length > 0) {
        throw new UsageError('Give --match-outline or a size, not both.');
      }
      const referenceThickness = outlineThickness(readPng(reference));
      const pieceThickness = outlineThickness(raster);
      if (referenceThickness === undefined || pieceThickness === undefined) {
        throw new UsageError(
          `No outline found in ${referenceThickness === undefined ? reference : ctx.values.input}; give a size instead.`,
        );
      }
      outline = { reference: referenceThickness, piece: pieceThickness };
      request = { scale: referenceThickness / pieceThickness };
    }
    const size = targetSize(raster.width, raster.height, request);
    const scaled = resizeRaster(raster, size.width, size.height, ctx.values.filter);
    // Faint pixels kept by the first crop can average to nothing, as in normalize.
    const recrop = crop ? contentBounds(scaled) : undefined;
    const resized = recrop === undefined ? scaled : cropRaster(scaled, recrop);
    writeOutputFile(ctx.values.out, encodePng(resized));
    print({
      image: ctx.values.input,
      out: ctx.values.out,
      from: dims(source),
      ...(bounds === undefined ? {} : { cropped: dims(raster) }),
      to: dims(resized),
      ...(outline === undefined
        ? {}
        : { outline: { reference: round2(outline.reference), piece: round2(outline.piece) } }),
    });
  },
});

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

const normalize = define({
  name: 'normalize',
  description: 'Crop, resize, pick insets at the final size, and optionally rebuild a minimal texture',
  examples: `slicewright normalize keyed.png --out ui/panel.png --width 480
slicewright normalize keyed.png --out ui/panel.png --width 480 --target phaser,css
slicewright normalize sprite.png --out ui/sprite.png --pixel-art --keep 4`,
  args: {
    input: image,
    out: { type: 'string', required: true, description: 'Normalized PNG to write' },
    ...sizeArgs,
    crop: {
      type: 'boolean',
      negatable: true,
      description: 'Crop transparent margins first (on by default)',
    },
    keep: {
      type: 'number',
      description: 'Rebuild keeping this many pixels of each uniform stretch span',
    },
    target: {
      type: 'string',
      description: `Also export for these targets, comma separated: ${Object.keys(sliceTargets).join(', ')}`,
    },
    atlas: { type: 'string', description: 'Also write a one-frame atlas JSON here' },
    name: {
      type: 'string',
      description: 'Asset name for --atlas and --target; defaults to the file name',
    },
    'image-ref': {
      type: 'string',
      description: 'How --target files refer to the image; defaults to its path from the output',
    },
    ...sliceArgs,
    'pixel-art': {
      type: 'boolean',
      description: 'Find the grid of upscaled pixel art, snap the size to it, and resize nearest',
    },
  },
  run: (ctx) => {
    const { input, out } = ctx.values;
    // Validate every option before any file is written.
    const targetIds = targetList(ctx.values.target);
    const assetName = ctx.values.name ?? basename(out).replace(/\.png$/i, '');
    if (targetIds.length > 0) {
      insideDirectory(dirname(out), assetName);
      imageReference(dirname(out), out, ctx.values['image-ref']);
    }
    if (ctx.values.atlas !== undefined) {
      imageReference(dirname(ctx.values.atlas), out, ctx.values['image-ref']);
    }
    const source = readPng(input);
    const result = normalizeRaster(source, {
      inspect: inspectOptions(ctx.values, undefined),
      crop: ctx.values.crop !== false,
      filter: ctx.values.filter,
      ...sizeRequest(ctx.values),
      ...(ctx.values.keep === undefined ? {} : { keep: ctx.values.keep }),
      pixelArt: ctx.values['pixel-art'] === true,
      ...(ctx.values['pixel-scale'] === undefined ? {} : { pixelScale: ctx.values['pixel-scale'] }),
    });
    writeOutputFile(out, encodePng(result.raster));
    let atlasOut: string | undefined;
    let atlasFindings: readonly Finding[] = [];
    let atlasOk = true;
    if (ctx.values.atlas !== undefined) {
      const phaser = phaserAtlas({
        name: ctx.values.name ?? basename(out).replace(/\.png$/i, ''),
        imagePath: out,
        imageRef: ctx.values['image-ref'],
        atlasPath: ctx.values.atlas,
        raster: result.raster,
        layout: result.report.layout,
      });
      atlasOk = phaser.ok;
      atlasOut = phaser.ok ? ctx.values.atlas : undefined;
      atlasFindings = phaser.findings;
    }
    const exports = targetIds.map((id) =>
      writeExport(id, {
        name: assetName,
        outDir: dirname(out),
        imagePath: out,
        imageRef: ctx.values['image-ref'],
        raster: result.raster,
        layout: result.report.layout,
      }),
    );
    print({
      image: input,
      out,
      atlas: atlasOut,
      ...(atlasFindings.length === 0 ? {} : { atlasFindings }),
      steps: result.steps,
      ...summary(result.report),
      // What --layout reads back; several regions per axis have no insets form.
      layout: result.report.layout,
      ...(exports.length === 0 ? {} : { exports }),
    });
    failOnErrors(result.report.ok && atlasOk && exports.every((item) => item.ok));
  },
});

const pack = define({
  name: 'pack',
  description: 'Pack the frames of several atlases into one image and JSON Hash atlas',
  examples: `slicewright pack ui/panel.json ui/button.json --out ui/ui.png --css`,
  args: {
    inputs: {
      type: 'positional',
      multiple: true,
      required: true,
      description: 'Atlas JSON files, such as the one-frame atlases normalize and export write, or plain PNGs',
    },
    out: {
      type: 'string',
      required: true,
      description: 'Output image path such as ui.png; the companion JSON atlas is written automatically',
    },
    name: {
      type: 'string',
      description: 'Texture key and file name for the atlas and stylesheet; defaults to the PNG name',
    },
    spacing: {
      type: 'number',
      default: defaultPackOptions.spacing,
      description: 'Transparent pixels between frames',
    },
    extrude: {
      type: 'number',
      default: defaultPackOptions.extrude,
      description: "Pixels of each frame's edge repeated outward",
    },
    css: {
      type: 'boolean',
      description: "Also write one stylesheet with a border-image class per frame, using each frame's own image",
    },
    ...matchArgs,
  },
  run: (ctx) => {
    const { out } = ctx.values;
    const outDir = dirname(out);
    const name = ctx.values.name ?? basename(out).replace(/\.png$/i, '');
    // Validate every option before any file is written.
    insideDirectory(outDir, `${name}.json`);
    insideDirectory(outDir, `${name}.css`);
    const result = buildPack({
      inputs: ctx.values.inputs,
      out,
      name,
      css: ctx.values.css === true,
      spacing: ctx.values.spacing,
      extrude: ctx.values.extrude,
      match: matchOptions(ctx.values),
      // Loader calls resolve from where the game is served; assume the working directory.
      servedFrom: process.cwd(),
    });
    for (const file of result.files) {
      writeOutputFile(file.path, file.contents);
    }
    print({
      inputs: ctx.values.inputs,
      files: result.files.map((file) => file.path),
      size: result.size,
      frames: result.frames,
      ok: result.ok,
      findings: result.report.findings,
      frameFindings: result.report.frames.map((frame) => ({
        name: frame.name,
        ok: frame.ok,
        findings: [...frame.findings, ...(frame.inspection?.findings ?? [])],
      })),
      ...(ctx.values.css === true ? { cssFindings: result.cssFindings } : {}),
      usage: result.usage,
    });
    failOnErrors(result.ok);
  },
});

const build = define({
  name: 'build',
  description: 'Build a single atlas from sliced UI pieces and plain sprites in a manifest',
  examples: `slicewright build ui.build.json
slicewright build ui.build.json --watch
# Manifest paths are relative to the file. The schema is optional, for editors:
# {
#   "$schema": "https://unpkg.com/slicewright/schema/build-manifest.schema.json",
#   "out": "ui/ui.png",
#   "pieces": [
#     { "input": "art/button.png", "name": "button", "width": 160, "targetSizes": ["120x48", "160x48"] },
#     { "input": "art/bubble-tail.png", "kind": "sprite" }
#   ]
# }`,
  args: {
    manifest: { type: 'positional', description: 'Build manifest JSON' },
    watch: {
      type: 'boolean',
      description: 'Build again when the manifest or a piece changes; prints one JSON line per build',
    },
  },
  run: async (ctx) => {
    const path = ctx.values.manifest;
    if (path === undefined) {
      throw new UsageError('Missing the manifest path.');
    }
    const baseDir = dirname(resolve(path));
    if (ctx.values.watch !== true) {
      const report = runBuild(buildManifest(path), baseDir, process.cwd(), [path]);
      print({ manifest: path, ...relativeBuildReport(report, baseDir) });
      failOnErrors(report.ok);
      return;
    }
    const status = await watchBuild(path, baseDir, buildManifest, (value) => {
      process.stdout.write(`${JSON.stringify(value)}\n`);
    });
    exitWithWatchStatus(status);
  },
});

/** Watches the files a command reads and exits with the last run's status. */
async function watchInputs(
  inputs: readonly string[],
  label: Readonly<Record<string, unknown>>,
  run: (record: (files: readonly string[]) => void) => WatchRun,
): Promise<void> {
  const status = await watchRuns(inputs, label, run, (value) => {
    process.stdout.write(`${JSON.stringify(value)}\n`);
  });
  exitWithWatchStatus(status);
}

function exitWithWatchStatus(status: WatchStatus): void {
  // The last run's outcome is the exit status, as for a single run.
  if (status === 'error') {
    process.exitCode = usageFailed;
  } else {
    failOnErrors(status === 'ok');
  }
}

/** Reads a manifest, reporting a bad one as a usage error. */
function buildManifest(path: string): BuildManifest {
  try {
    return loadBuildManifest(path);
  } catch (error) {
    if (missingFile(error) !== undefined) {
      throw new UsageError(`${path} does not exist.`);
    }
    throw new UsageError(`${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const browserReport = define({
  name: 'browser-report',
  description: 'Create an offline HTML viewer from browser artifacts',
  examples: `slicewright browser-report test-results/panel/slicewright-panel --out reports/panel.html`,
  args: {
    input: { type: 'positional', required: true, description: 'Artifact directory' },
    out: { type: 'string', required: true, description: 'New HTML output file (must not exist)' },
  },
  run: async (ctx) => {
    const result = await writeBrowserReportHtml(ctx.values.input, ctx.values.out);
    print(result);
    failOnErrors(result.ok);
  },
});

const targets = define({
  name: 'targets',
  description: 'List export targets and what each can represent',
  examples: `slicewright targets`,
  run: () => {
    // An object like every other command's output, so fields can be added.
    print({
      targets: Object.values(sliceTargets).map(({ id, label, status, capabilities }) => ({
        id,
        label,
        status,
        capabilities,
      })),
    });
  },
});

const commandsCommand = define({
  name: 'commands',
  description: 'Print every command with its options, exit codes, and examples as JSON',
  examples: `slicewright commands
slicewright commands normalize`,
  args: {
    command: { type: 'positional', required: false, description: 'Describe only this command' },
  },
  run: (ctx) => {
    const only = ctx.values.command;
    if (only !== undefined && !Object.hasOwn(describedCommands, only)) {
      const guess = didYouMean(only, Object.keys(describedCommands));
      throw new UsageError(
        `Unknown command "${only}".${guess === undefined ? '' : ` Did you mean ${guess}?`} Commands: ${Object.keys(describedCommands).join(', ')}.`,
      );
    }
    print(
      describeCommands(
        {
          name: 'slicewright',
          version,
          description: main.description ?? '',
          commands: describedCommands,
          exits: describedExits,
          aliases: flagAliases,
          requiredInRun,
        },
        only,
      ),
    );
  },
});

const exportCommand = define({
  name: 'export',
  description: 'Export the slice layout for one or more engine targets',
  examples: `slicewright export ui/panel.png --target unity,godot --out-dir exports`,
  args: {
    input: image,
    target: {
      type: 'string',
      required: true,
      description: `Targets, comma separated: ${Object.keys(sliceTargets).join(', ')}`,
    },
    'out-dir': { type: 'string', default: '.', description: 'Directory for the exported files' },
    'image-ref': {
      type: 'string',
      description: 'How the exported files refer to the image; defaults to its path from --out-dir',
    },
    name: { type: 'string', description: 'Asset name; defaults to the file name' },
    ...sliceArgs,
  },
  run: (ctx) => {
    const { input } = ctx.values;
    const raster = readPng(input);
    const report = inspectRaster(raster, inspectOptions(ctx.values, raster));
    const exports = targetList(ctx.values.target).map((id) =>
      writeExport(id, {
        name: ctx.values.name ?? basename(input).replace(/\.png$/i, ''),
        outDir: ctx.values['out-dir'],
        imagePath: input,
        imageRef: ctx.values['image-ref'],
        raster,
        layout: report.layout,
      }),
    );
    print({ image: input, ...summary(report), exports });
    failOnErrors(report.ok && exports.every((item) => item.ok));
  },
});

/**
 * Writes a Phaser atlas through the Phaser target, so `frame` and
 * `normalize --atlas` get the same capability checks and image reference as
 * `export --target phaser`. Without a path the atlas is returned instead.
 */
function phaserAtlas(options: {
  readonly name: string;
  readonly imagePath: string;
  readonly imageRef: string | undefined;
  readonly atlasPath: string | undefined;
  readonly raster: Raster;
  readonly layout: SliceLayout;
}): { ok: boolean; atlas: unknown; findings: readonly Finding[] } {
  const imageRef =
    options.atlasPath === undefined
      ? (options.imageRef ?? basename(options.imagePath))
      : imageReference(dirname(options.atlasPath), options.imagePath, options.imageRef);
  const result = exportForTarget('phaser', {
    name: options.name,
    imageRef,
    raster: options.raster,
    layout: options.layout,
  });
  const ok = !result.findings.some((finding) => finding.severity === 'error');
  const contents = result.files[0]?.contents;
  if (!ok || typeof contents !== 'string') {
    return { ok: false, atlas: undefined, findings: result.findings };
  }
  if (options.atlasPath !== undefined) {
    writeOutputFile(options.atlasPath, contents);
  }
  return {
    ok,
    atlas: options.atlasPath ?? (JSON.parse(contents) as unknown),
    findings: result.findings,
  };
}

/**
 * How a file written in `directory` refers to the image: the given reference,
 * else the image's path from there. Two Windows drives have no relative path,
 * so that needs a given reference.
 */
function imageReference(directory: string, imagePath: string, given: string | undefined): string {
  if (given !== undefined) {
    return given;
  }
  const path = relativeUrl(directory, imagePath);
  if (path === undefined) {
    throw new UsageError(
      `${imagePath} has no relative path from ${directory} (another drive); pass --image-ref with the path the engine should load.`,
    );
  }
  return path || basename(imagePath);
}

/**
 * `file` joined to `directory`. Only a plain file name is accepted: a path
 * component, even one inside the directory, could pass through a symlink.
 */
function insideDirectory(directory: string, file: string): string {
  if (file.includes('/') || file.includes('\\') || file === '.' || file === '..') {
    throw new UsageError(
      `"${file}" must be a plain file name; pick a --name without path separators.`,
    );
  }
  const path = join(directory, file);
  const inside = relative(resolve(directory), resolve(path));
  // A leading ".." component escapes; a name such as "..panel" does not.
  if (inside === '' || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new UsageError(`"${file}" would be written outside ${directory}; pick a plain --name.`);
  }
  return path;
}

function targetList(value: string | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  const ids = value
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  if (ids.length === 0) {
    throw new UsageError(
      `--target names no target. Known targets: ${Object.keys(sliceTargets).join(', ')}.`,
    );
  }
  for (const id of ids) {
    if (findTarget(id) === undefined) {
      const guess = didYouMean(id, Object.keys(sliceTargets));
      throw new UsageError(
        `Unknown target "${id}".${guess === undefined ? '' : ` Did you mean ${guess}?`} Known targets: ${Object.keys(sliceTargets).join(', ')}.`,
      );
    }
  }
  return ids;
}

function writeExport(
  id: string,
  options: {
    readonly name: string;
    readonly outDir: string;
    readonly imagePath: string;
    readonly imageRef?: string | undefined;
    readonly raster: Raster;
    readonly layout: SliceLayout;
  },
): { target: string; ok: boolean; files: string[]; usage: string; findings: readonly Finding[] } {
  const imageRef = imageReference(options.outDir, options.imagePath, options.imageRef);
  // Loader calls resolve from where the game is served; assume the working directory.
  const loaderImage = relativeUrl(process.cwd(), options.imagePath);
  const loaderDirectory = relativeUrl(process.cwd(), options.outDir);
  const result = exportForTarget(id, {
    name: options.name,
    imageRef,
    raster: options.raster,
    layout: options.layout,
    // On another drive there is no loader-relative path; targets fall back to the reference.
    ...(loaderImage === undefined || loaderDirectory === undefined
      ? {}
      : { loaderPaths: { image: loaderImage, directory: loaderDirectory } }),
  });
  const files = result.files.map((file) => {
    const path = insideDirectory(options.outDir, file.path);
    writeOutputFile(path, file.contents);
    return path;
  });
  return {
    target: id,
    ok: !result.findings.some((finding) => finding.severity === 'error'),
    files,
    usage: result.usage,
    findings: result.findings,
  };
}

/** Insets given as borders need the final image size, so they are resolved against `raster`. */
function inspectOptions(values: SliceValues, raster: Raster | undefined): InspectOptions {
  if (values.insets !== undefined && values.borders !== undefined) {
    throw new UsageError('Give --insets or --borders, not both.');
  }
  if (values.borders !== undefined && raster === undefined) {
    throw new UsageError('--borders depends on the final size; use --insets with normalize.');
  }
  const insets =
    values.insets !== undefined
      ? parseInsets(values.insets)
      : values.borders !== undefined && raster !== undefined
        ? scale9BordersToInsets(parseBorders(values.borders), raster.width, raster.height)
        : undefined;
  if (values.layout !== undefined) {
    if (raster === undefined) {
      throw new UsageError(
        '--layout fits one image size; use it with inspect, preview, frame, or export.',
      );
    }
    if (insets !== undefined || values.regions === 'multi' || values.mode !== 'auto' || values.tile !== undefined) {
      throw new UsageError(
        '--layout already holds the insets, mode, regions, and tiling; drop --insets, --borders, --mode, --regions, and --tile.',
      );
    }
  }
  const tile = values.tile ?? '';
  return {
    ...matchOptions(values),
    mode:
      values.mode === 'nine' || values.mode === 'three' || values.mode === 'three-vertical'
        ? values.mode
        : 'auto',
    regions: values.regions === 'multi' ? 'multi' : 'single',
    tile: { x: tile.includes('x'), y: tile.includes('y') },
    ...(insets === undefined ? {} : { insets }),
    ...(values.padding === undefined ? {} : { contentPadding: parseInsets(values.padding) }),
    ...(values['pixel-art'] === true ? { pixelArt: true } : {}),
    ...(values['pixel-scale'] === undefined ? {} : { pixelScale: values['pixel-scale'] }),
    ...(values.layout === undefined ? {} : { layout: readLayout(values.layout) }),
  };
}

/** A layout from a JSON file: a report with a `layout` field, or the layout itself. */
function readLayout(path: string): SliceLayout {
  let json: unknown;
  try {
    json = parseJsonFile(readFileSync(path, 'utf8'), `--layout ${path}`);
  } catch (error) {
    if (missingFile(error) !== undefined) {
      throw new UsageError(`--layout ${path} does not exist.`);
    }
    if (error instanceof InvalidJsonError) {
      throw new UsageError(error.message);
    }
    throw new UsageError(
      `--layout ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    return readLayoutJson(json);
  } catch (error) {
    throw new UsageError(
      `--layout ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function matchOptions(values: {
  readonly tolerance: number;
  readonly 'outlier-ratio': number;
  readonly noise: string;
}): InspectOptions {
  const tolerance = values.tolerance;
  const outlierRatio = values['outlier-ratio'];
  if (!(tolerance >= 0 && tolerance <= 255)) {
    throw new UsageError('--tolerance must be between 0 and 255.');
  }
  if (!(outlierRatio >= 0 && outlierRatio < 1)) {
    throw new UsageError('--outlier-ratio must be at least 0 and below 1.');
  }
  return {
    ...defaultInspectOptions,
    tolerance,
    outlierRatio,
    noise: values.noise === 'off' ? 'off' : 'auto',
  };
}

function sizeRequest(values: {
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly scale?: number | undefined;
}): { width?: number; height?: number; scale?: number } {
  const { width, height, scale } = values;
  if (scale !== undefined && (width !== undefined || height !== undefined)) {
    throw new UsageError('Give --scale or --width/--height, not both.');
  }
  return {
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(scale === undefined ? {} : { scale }),
  };
}

function parseTargetSize(value: string | undefined): Pick<InspectOptions, 'targetSize'> {
  if (value === undefined) {
    return {};
  }
  const size = parseDisplaySize(value);
  if (size === undefined) {
    throw new UsageError(
      '--target-size takes WIDTHxHEIGHT in whole non-negative pixels, for example 160x48.',
    );
  }
  return { targetSize: size };
}

function previewOptions(values: {
  readonly cells?: string | undefined;
  readonly zoom: number;
  readonly 'max-width': number;
}): PreviewOptions {
  const zoom = values.zoom;
  const maxWidth = values['max-width'];
  if (!Number.isInteger(zoom) || zoom < 1 || zoom > 8) {
    throw new UsageError('--zoom must be a whole number from 1 to 8.');
  }
  if (!Number.isInteger(maxWidth) || maxWidth < 1) {
    throw new UsageError('--max-width must be a positive whole number.');
  }
  if (values.cells === undefined) {
    return { zoom, maxWidth };
  }
  const names = values.cells.split(',').map((name) => name.trim());
  const cells = names.filter((name): name is PreviewCellLabel =>
    (previewCellLabels as readonly string[]).includes(name),
  );
  const unknown = names.filter((name) => !(previewCellLabels as readonly string[]).includes(name));
  if (unknown.length > 0 || cells.length === 0) {
    const guess = unknown
      .map((name) => didYouMean(name, previewCellLabels))
      .find((name) => name !== undefined);
    throw new UsageError(
      `--cells takes ${previewCellLabels.join(', ')}; got ${values.cells}.${guess === undefined ? '' : ` Did you mean ${guess}?`}`,
    );
  }
  return { cells, zoom, maxWidth };
}

/** Announces the resolved texture before checking it so a watch can recover when it appears. */
function atlasTexturePath(
  atlasPath: string,
  json: unknown,
  override?: string,
  record?: (image: string) => void,
): string {
  if (override !== undefined) {
    record?.(override);
    return override;
  }
  const image = atlasImage(json, atlasPath);
  const path = isAbsolute(image) ? image : join(dirname(atlasPath), image);
  record?.(path);
  if (!existsSync(path)) {
    throw new UsageError(
      `${path} does not exist; ${atlasPath} names it as meta.image. Pass --image for another file.`,
    );
  }
  return path;
}

function atlasImage(json: unknown, path: string): string {
  if (typeof json === 'object' && json !== null && 'meta' in json) {
    const meta = (json as { meta?: { image?: unknown } }).meta;
    if (typeof meta?.image === 'string') {
      return meta.image;
    }
  }
  throw new UsageError(`${path} has no meta.image; pass --image.`);
}

function summary(report: InspectReport): Pick<
  InspectReport,
  | 'ok'
  | 'mode'
  | 'insets'
  | 'insetsSource'
  | 'scale9Borders'
  | 'minSize'
  | 'targetSize'
  | 'tile'
  | 'contentPadding'
  | 'findings'
> {
  const { ok, mode, insets, insetsSource, scale9Borders, minSize, tile, contentPadding, findings } =
    report;
  return {
    ok,
    mode,
    insets,
    insetsSource,
    scale9Borders,
    minSize,
    tile,
    contentPadding,
    findings,
    ...(report.targetSize === undefined ? {} : { targetSize: report.targetSize }),
  };
}

function readPng(path: string | undefined): Raster {
  if (path === undefined) {
    throw new UsageError('Missing the input path.');
  }
  return decodePng(readFileSync(path));
}

function dims(raster: Raster): { width: number; height: number } {
  return { width: raster.width, height: raster.height };
}

function failOnErrors(ok: boolean): void {
  if (!ok) {
    process.exitCode = findingsFailed;
  }
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

class UsageError extends Error {}

const version = (
  JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ) as { version: string }
).version;

/** The program's own command, run without a subcommand. */
export const main = define({
  name: 'slicewright',
  description: 'Prompt, inspect, and preview nine-slice and three-slice UI art.',
  examples: `# Key a generated image, normalize it with a Phaser atlas, then check it
slicewright key generated.png --out keyed.png
slicewright normalize keyed.png --width 480 --out ui/panel.png --target phaser
slicewright preview ui/panel.png --out panel-sheet.png
slicewright atlas ui/panel.json`,
  run: () => {
    process.stdout.write('Run slicewright --help for the commands.\n');
    process.exitCode = usageFailed;
  },
});

/** Every subcommand by name; `commands`, help, and docs read their definitions from here. */
export const subCommands = {
  'browser-report': browserReport,
  prompt,
  inspect,
  compare,
  preview,
  frame,
  atlas,
  key,
  resize,
  normalize,
  pack,
  build,
  export: exportCommand,
  targets,
  commands: commandsCommand,
};

/** The exit codes each command can end with; 1 only where a finding or report can fail. */
const commandExits: Record<keyof typeof subCommands, readonly ExitCode[]> = {
  'browser-report': [0, 1, 2],
  prompt: [0, 2],
  inspect: [0, 1, 2],
  compare: [0, 1, 2],
  preview: [0, 2],
  frame: [0, 1, 2],
  atlas: [0, 1, 2],
  key: [0, 2],
  resize: [0, 2],
  normalize: [0, 1, 2],
  pack: [0, 1, 2],
  build: [0, 1, 2],
  export: [0, 1, 2],
  targets: [0, 2],
  commands: [0, 2],
};

/** Flags a command's handler insists on although the parser does not, by command. */
const requiredInRun: Readonly<Record<string, readonly string[]>> = { prompt: ['kind', 'style'] };

/** The options `name` needs: those the parser requires and those its handler does. */
function requiredOptions(name: string | undefined): string[] {
  const command =
    name !== undefined && Object.hasOwn(subCommands, name)
      ? subCommands[name as keyof typeof subCommands]
      : undefined;
  if (command === undefined) {
    return [];
  }
  const args = (command.args ?? {}) as Readonly<Record<string, { readonly type: string; readonly required?: boolean }>>;
  return [
    ...Object.entries(args)
      .filter(([, arg]) => arg.type !== 'positional' && arg.required === true)
      .map(([key]) => key),
    ...(requiredInRun[name ?? ''] ?? []),
  ];
}

/** The exit codes `name` can end with and their meanings; every code for the program. */
function exitCodeRows(name: string | undefined): Array<readonly [number, string]> {
  const codes: readonly ExitCode[] =
    name === undefined ? [0, 1, 2] : (commandExits[name as keyof typeof commandExits] ?? [0, 2]);
  return codes.map((code) => [code, exitCodeMeanings[code]] as const);
}

/** Second names of flags, by command: each alias maps to the flag it stands for. */
export const flagAliases = {
  compare: { as: 'kind' },
  key: { 'keep-below': 'keep', 'drop-above': 'drop' },
} as const satisfies Partial<Record<keyof typeof subCommands, Record<string, string>>>;

// Every flag that takes a number, so `--tolerance -1` reaches validation.
const flagTypes = Object.values(subCommands).flatMap((command) =>
  Object.entries(command.args ?? {}).map(([name, arg]) => [`--${name}`, arg.type] as const),
);
const numberFlags = new Set(
  flagTypes.filter(([, type]) => type === 'number').map(([flag]) => flag),
);
// The set is shared by every command, so a flag name must mean a number everywhere or nowhere.
const clashes = flagTypes.filter(([flag, type]) => type !== 'number' && numberFlags.has(flag));
if (clashes.length > 0) {
  throw new Error(
    `Flags that take a number in one command and not in another: ${clashes.map(([flag]) => flag).join(', ')}.`,
  );
}

/** The word the shell is completing: the last one, without a `--flag=` in front. */
function completionWord(): string {
  const word = process.argv.at(-1) ?? '';
  return word.startsWith('-') && word.includes('=') ? word.slice(word.indexOf('=') + 1) : word;
}

const png = { files: ['.png'] } as const;
const json = { files: ['.json'] } as const;
const anyFile = { files: [] } as const;
const layoutPaths = { layout: json } as const;

/** Candidates for every argument the shell completes; see docs/spec.md#shell-completion. */
export const shellCompletion = completionConfig({
  commands: subCommands,
  paths: {
    'browser-report': { input: 'directory', out: anyFile },
    prompt: { from: json },
    inspect: { input: png, ...layoutPaths },
    compare: { inputs: png },
    preview: { input: { files: ['.png', '.json'] }, image: png, out: png, ...layoutPaths },
    frame: { input: png, out: json, ...layoutPaths },
    atlas: { input: json },
    key: { input: png, out: png },
    resize: { input: png, out: png, 'match-outline': png },
    normalize: { input: png, out: png, atlas: json, ...layoutPaths },
    pack: { inputs: { files: ['.json', '.png'] }, out: png },
    build: { manifest: json },
    export: { input: png, 'out-dir': 'directory', ...layoutPaths },
  },
  lists: {
    normalize: { target: Object.keys(sliceTargets) },
    export: { target: Object.keys(sliceTargets) },
  },
  commandNames: { commands: 'command' },
  word: completionWord,
});

/** `complete --help`: the plugin's command declares no arguments for gunshi to list. */
const completeHelp = `Generate shell completion script

USAGE:
  slicewright complete <${completionShells.join('|')}>

The script goes to stdout. See README.md#shell-completion for where to put it.

EXAMPLES:
  slicewright complete bash > ~/.local/share/bash-completion/completions/slicewright

EXIT CODES:
  0  ${exitCodeMeanings[0]}
  2  ${exitCodeMeanings[2]}
`;

/**
 * `complete` as the command catalog and agent help describe it; the completion
 * plugin runs it, so it is not one of the parser's subcommands.
 */
const completeCommand = {
  description: 'Print a shell completion script; its stdout is the script, not JSON',
  examples: 'slicewright complete bash > ~/.local/share/bash-completion/completions/slicewright',
  args: {
    shell: { type: 'positional', description: `Shell: ${completionShells.join(', ')}` },
  },
} as const;

/** Every command the catalog and agent help describe: the subcommands and `complete`. */
const describedCommands = { ...subCommands, complete: completeCommand };

/** The exit codes of every described command. */
const describedExits = { ...commandExits, complete: [0, 2] } as const satisfies Record<
  keyof typeof describedCommands,
  readonly ExitCode[]
>;

/** Plugins the program runs with: `complete <shell>` prints a shell completion script. */
const plugins: Plugin[] = [completion({ config: { subCommands: shellCompletion } })];

/** How the program runs its commands; shared by the CLI and the generated command reference. */
export const cliOptions = {
  name: 'slicewright',
  version,
  subCommands,
  // Keep stdout free of banners and send errors to stderr.
  renderHeader: null,
  renderValidationErrors: null,
  renderUsage: async (ctx: CommandContext) =>
    ctx.name === 'complete'
      ? completeHelp
      : tidyUsage(await renderUsage(ctx), {
          entry: ctx.callMode === 'entry',
          negated: { crop: 'Keep transparent margins instead of cropping them' },
          required: requiredOptions(ctx.callMode === 'entry' ? undefined : ctx.name),
          exitCodes: exitCodeRows(ctx.callMode === 'entry' ? undefined : ctx.name),
        }),
  // Unknown or misspelled flags, and extra words after a command's arguments,
  // are errors, not silently ignored.
  strict: true,
  strictPositionals: true,
  plugins,
} as const;

/** What agent-mode help describes: every command, `complete` included. */
export const helpProgram = {
  name: cliOptions.name,
  version,
  description: main.description ?? '',
  commands: describedCommands,
  requiredInRun,
  exits: describedExits,
  stdout: { complete: 'the completion script' },
};

async function runCli(argv: readonly string[]): Promise<void> {
  // Under an AI agent (or SLICEWRIGHT_AGENT=1) help is concise and messages are plain text.
  const agent = agentMode(getAgentProfile(), process.env);
  try {
    const completeProblem = completeUsageProblem(argv);
    if (completeProblem !== undefined) {
      throw new UsageError(completeProblem);
    }
    await cli(
      joinNegativeNumbers(argv, numberFlags),
      main,
      agent.on
        ? {
            ...cliOptions,
            renderUsage: (ctx) => Promise.resolve(conciseHelp(helpProgram, ctx.name)),
          }
        : cliOptions,
    );
  } catch (error) {
    const named = argv.find((arg) => !arg.startsWith('-'));
    const messages = friendlyCliErrors(error, {
      command:
        named !== undefined && (Object.hasOwn(subCommands, named) || named === 'complete')
          ? named
          : undefined,
      // `complete` comes from the completion plugin, not the command table.
      commands: [...Object.keys(subCommands), 'complete'],
    });
    const text = messages.map((message) => `slicewright: ${message}\n`).join('');
    process.stderr.write(agent.on ? plain(text) : text);
    process.exitCode = usageFailed;
  }
}

/** True when Node started this file as the program, not when a test imports it. */
function startedAsProgram(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) {
    return false;
  }
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (startedAsProgram()) {
  await runCli(process.argv.slice(2));
}
