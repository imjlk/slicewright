import { deepStrictEqual, ok, strictEqual } from 'node:assert/strict';
import { test } from 'node:test';

import { diagnosticMarkers, renderDiagnostics } from '../src/diagnostics.js';
import type { PreviewSheet } from '../src/index.js';
import type { Finding } from '../src/inspect.js';
import { layoutFromInsets } from '../src/layout.js';
import { createRaster, pixelOffset } from '../src/raster.js';
import { renderPreviewSheet } from '../src/render.js';

/**
 * @evidence docs/spec.md#preview-diagnostics Marks nonuniform pairs, seam ends, and interior alpha pixels, adds the cell only when something is marked, and omits it with a reason when it is requested but nothing is marked.
 * @evidenceReview docs/spec.md#preview-diagnostics #29600a0 Rechecked markers and that requesting diagnostics with no marked finding omits the cell, writes the rest of the sheet, and reports the reason.
 * @evidence docs/spec.md#preview-sheet Checks legacy sheet construction, rendered omissions, and repeated cell names.
 * @evidenceReview docs/spec.md#preview-sheet #7768c1d Checked the typed legacy fixture and the rendered and omitted cell lists for repeated requests.
 */
export function drawsDiagnostics(): void {
  const source = createRaster(12, 10);
  source.data.fill(255);
  source.data[pixelOffset(source, 5, 5) + 3] = 100;
  const findings: Finding[] = [
    {
      code: 'stretch.x.nonuniform',
      severity: 'error',
      message: '',
      details: { axis: 'x', pair: [4, 5] },
    },
    {
      code: 'tile.y.seam',
      severity: 'warning',
      message: '',
      details: { axis: 'y', span: { start: 3, end: 7 }, period: 3 },
    },
    {
      code: 'alpha.interior',
      severity: 'warning',
      message: '',
      details: { region: { x: 3, y: 2, width: 6, height: 5 } },
    },
    { code: 'noise.high', severity: 'warning', message: '' },
  ];
  const markers = diagnosticMarkers(source, findings);
  deepStrictEqual(
    markers.map((marker) => [marker.code, marker.kind, marker.rects.length]),
    [
      ['stretch.x.nonuniform', 'line', 2],
      ['tile.y.seam', 'line', 2],
      ['alpha.interior', 'pixel', 1],
    ],
  );
  deepStrictEqual(markers[1]?.rects[1], { x: 0, y: 6, width: 12, height: 1 });

  const drawn = renderDiagnostics(source, markers);
  deepStrictEqual(
    [...drawn.data.subarray(pixelOffset(drawn, 4, 0), pixelOffset(drawn, 4, 0) + 4)],
    [255, 32, 32, 255],
  );
  deepStrictEqual(
    [...drawn.data.subarray(pixelOffset(drawn, 5, 5), pixelOffset(drawn, 5, 5) + 4)],
    [255, 220, 0, 255],
  );
  deepStrictEqual(
    [...drawn.data.subarray(pixelOffset(drawn, 0, 0), pixelOffset(drawn, 0, 0) + 4)],
    [192, 192, 192, 255],
  );

  const layout = layoutFromInsets({ left: 2, right: 2, top: 2, bottom: 2 }, 12, 10);
  const sheet = renderPreviewSheet(source, layout, { findings });
  const legacySheet: PreviewSheet = {
    raster: sheet.raster,
    cells: sheet.cells,
    markers: sheet.markers,
  };
  strictEqual(legacySheet.omitted, undefined);
  strictEqual(sheet.omitted.length, 0);
  strictEqual(sheet.cells.at(-1)?.label, 'diagnostics');
  strictEqual(sheet.markers.length, 3);
  ok(!renderPreviewSheet(source, layout).cells.some((cell) => cell.label === 'diagnostics'));
  const withoutMarks = renderPreviewSheet(source, layout, { cells: ['diagnostics'] });
  ok(!withoutMarks.cells.some((cell) => cell.label === 'diagnostics'));
  ok(withoutMarks.cells.length > 0);
  deepStrictEqual(withoutMarks.omitted, [
    { label: 'diagnostics', reason: 'no finding marks a place in this image' },
  ]);
  const sourceOnly = renderPreviewSheet(source, layout, {
    cells: ['diagnostics', 'source', 'source', 'diagnostics'],
  });
  deepStrictEqual(
    sourceOnly.cells.map((cell) => cell.label),
    ['source'],
  );
  deepStrictEqual(sourceOnly.omitted, withoutMarks.omitted);

  // A saved finding with only a region still works above. A band finding
  // explicitly excludes partial pixels in the otherwise healthy center.
  source.data[pixelOffset(source, 3, 2) + 3] = 1;
  source.data[pixelOffset(source, 7, 5) + 3] = 223;
  source.data[pixelOffset(source, 8, 5) + 3] = 223;
  const band = diagnosticMarkers(source, [
    {
      code: 'alpha.interior',
      severity: 'warning',
      message: '',
      details: {
        region: { x: 2, y: 1, width: 8, height: 8 },
        exclude: { x: 4, y: 3, width: 4, height: 4 },
      },
    },
  ]);
  deepStrictEqual(band[0]?.rects, [
    { x: 3, y: 2, width: 1, height: 1 },
    { x: 8, y: 5, width: 1, height: 1 },
  ]);
}

void test('preview diagnostics', drawsDiagnostics);
