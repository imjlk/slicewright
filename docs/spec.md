# slicewright specification

This document is the contract the source and tests answer for. Every H2 section
is a requirement: `@ttsc/evidence` fails the build until at least one source
function and one test function cite it.

The development environment must load before the pinned tools are installed,
without an inherited `GOROOT`. After `mise install`, ttsc source-plugin builds
use the Go selected by mise so the compiler and `GOROOT` stay aligned.
The repository's graph MCP launcher uses that same environment and the
lockfile-installed graph package. Cache relocation is a local opt-in; default
ttsc cache management remains enabled.

## Package root

The package root exports the art pipeline and nothing else. A caller can load
a PNG, remove a chroma key, resize, inspect and verify a layout, plan a prompt
and corrections from a report, normalize, render a preview, compare pieces,
pack frames, build from a manifest, read a Phaser or Aseprite sheet, and export
a layout to a target. `packageRootExports()` lists those runtime names. Types
travel with the functions and are not a second runtime list.

CLI argument parsing is not on the root. `joinNegativeNumbers`,
`aliasedValue`, and `AliasClashError` stay inside the command-line program and
are absent from the package entry. Help, completion, agent mode, and file
watching are absent too. Browser capture and Playwright matchers stay on
`slicewright/browser` and `slicewright/playwright`.

## PNG input

slicewright reads PNG files and works on straight-alpha RGBA, 8 bits per channel.
Truecolor and grayscale PNGs at 8 or 16 bits keep their color samples and any
alpha channel. When a `tRNS` chunk names a transparent color, only pixels
matching every sample at the original depth become transparent. Conversion to
8 bits then keeps the high byte of each 16-bit sample. A suggested palette in
a truecolor image has no effect on its pixels. Indexed PNGs at 1, 2, 4, or 8
bits expand through their palette, including its alpha values. Grayscale below
8 bits and animated PNGs are refused with an error that names the reason.

## Slice insets

Insets are four sizes in pixels, `left`, `right`, `top`, and `bottom`, that
describe the layouts with at most one flexible span per axis (see Slice
layouts): they are how callers give a nine-slice and how engines such as Phaser
store one. Corners keep their size, the top and bottom edges stretch
horizontally, the left and right edges stretch vertically, and the center
stretches both ways. The stretchable span on each axis must be at least one
pixel wide, so `left + right` must be smaller than the width and `top + bottom`
smaller than the height. When the fixed segments take more than half of an
axis that resizes, an `insets.large` warning says how little stretches and how
far the art can shrink, and points at `--mode three` when the height is mostly
fixed (a pill's ends are rounded across the whole height) or `--mode
three-vertical` when the width is.

## Slice layouts

Every slicing scheme is one engine-neutral layout: each axis is a list of
segments that cover it in order, and each segment is `fixed` (keeps its size),
`stretch`, or `tile`. A nine-slice has one flexible segment per axis between
fixed ones; a three-slice has a fully fixed vertical axis; a vertical
three-slice has a fully fixed horizontal axis; a multi-region layout has more
than one flexible segment on an axis; a layout with nothing flexible is
`fixed`. Segment bounds are whole pixels. Insets convert to a layout and back
whenever each axis has at most one
flexible segment, and a fixed axis converts to zero insets on both sides. The
minimum size of a layout is the sum of its fixed segments on each axis.

## Stretch detection

Insets are detected from the image when the caller gives none. Two adjacent
columns match when, on every row, their premultiplied RGBA values differ by no
more than the tolerance (default 4 of 255); an outlier ratio (default 0) allows
that fraction of rows, rounded up, to differ. The longest run of matching
columns inside the content bounds is the horizontal stretch span. Ties prefer
the run that covers the content center, then the run closest to it. Rows are
detected the same way.
A run shorter than 10% of the content (and at least two lines) is not trusted.
When no adjacent pair matches, or the run is too short and no repeating span
(see Repeating edges) is long enough either, the span falls back to the single
center line and a `stretch.<axis>.none` or `stretch.<axis>.short` warning says
that stretching will smear detail.

Generated art is never exactly flat. With noise handling on (the default), a
noise floor is measured for each axis in the units line matching uses: for each
adjacent line pair inside the central half of the content, the 98th percentile
of their pixel differences over the central half of the line, and the median of
those over the pairs. Edges and corners stay out of the sample, so a patterned
border is not taken for noise, and a gradient raises only its own axis. An axis
whose floor is above zero matches with a tolerance of three times the floor,
raised no higher than 24, and an outlier ratio of at least 2%; a
`noise.tolerance` finding records both axes. Floors above 8 on both axes mean
texture or a defect such as a hole in the alpha rather than noise, and add a
`noise.high` warning. Clean art measures zero and keeps exact matching.

## Repeating edges

Ornate edges often carry a pattern, such as a rope or a chain, that cannot
stretch but can tile. When an axis has no trustworthy uniform run, detection
looks for a span whose every line matches the line one period later, for
periods from 2 to a quarter of the content length and at most 64. The longest
such span, trimmed to whole periods (with the leftover lines placed so the span's
midpoint sits nearest the center) and holding at least two, becomes the
stretch span when it reaches 10% of the content; ties prefer the shorter period,
then the span nearest the center. That axis is then tiled, and a
`tile.<axis>.auto` finding names the period and tells the caller to enable
tiling on the engine object, because engines read tiling from the object rather
than from atlas data.

## Three-slice

A layout whose `top` and `bottom` are both zero is a three-slice: it stretches
horizontally and its height stays fixed to the image. In automatic mode an image
with no vertical stretch span becomes a three-slice and an informational
`three-slice.auto` finding records the choice. Forcing three-slice mode sets
`top` and `bottom` to zero.

## Vertical three-slice

A vertical three-slice keeps its width and stretches only vertically, like a
scroll bar track. In automatic mode, when no two adjacent columns match but rows
do, the layout becomes a vertical three-slice and a `three-slice.vertical.auto`
finding records it. Forcing the mode sets `left` and `right` to zero and skips
the column checks.

## Multiple stretch regions

Some art has fixed detail in the middle of an edge, such as a crest on a title
plate, with stretchable lengths on both sides. With multiple regions requested,
every uniform run on an axis that reaches 10% of the content becomes its own
stretch segment, with fixed segments between them. This refines whichever
single layout detection found, including a three-slice or vertical three-slice.
An axis with only one such run keeps the single-region result, a tiled axis and
an axis the layout keeps fixed are never split, and a
`regions.multi` finding records the counts and says that no target exports
more than one region per axis, so the fixed detail, such as a crest or a tail,
is drawn as its own sprite. The body is a nine-slice when both axes still
resize, a three-slice when only the width does, and a vertical three-slice
when only the height does. A three-slice body also says to pass `--mode three`
on later inspect, normalize, preview, and export of that body, and a vertical three-slice
says `--mode three-vertical`, because omitting the flag detects a nine-slice
again. A nine-slice body names no mode flag. The reported
insets are the outermost flexible lines. Multiple regions are only detected,
so asking for them together with given insets is refused. The layout renders
in previews. Export writes no files and reports `target.unsupported`; that
error names the target and repeats the same remedy instead of suggesting
another target.

A rebuilt multi-region texture is too small for detection to find its regions
again, so normalization reports the full `layout` for every result, single- or
multi-region, and the report can be given back as a layout file as it is.
Given back as a layout file, a layout replaces detection and insets, and the
report's `insetsSource` is `layout` (every report that describes a layout,
including preview, frame, export, and normalize, says where its insets came
from: `detected`, `given`, or `layout`): each axis
must cover the image in order (a `layout.size` error otherwise), every stretch
segment must be uniform (a `stretch.<axis>.nonuniform` error otherwise), and the
insets are the outermost flexible lines. The layout's `content` padding, when
present, is used as given padding (validated the same way) unless padding is
given separately.

## Stretch uniformity

Insets that leave no stretch span are an `insets.invalid` error reported on a
layout that resizes nothing. When the caller supplies valid insets, every column
inside the horizontal stretch span
must match its neighbor, and every row inside the vertical span must match its
neighbor. A mismatch is an error that names the first offending pair, because
stretching that span changes the art. An axis in tiling mode is exempt and is
checked for seams instead.

## Transparent margins

Fully transparent rows and columns on the image border are margins. They become
part of the corners, which raises the minimum display size and wastes atlas
space, so a margin produces a `margin.transparent` warning with the content
bounds. A fully transparent image is an error.

## Chroma spill

Images generated on a chroma-key background often keep a tinted fringe after the
key is removed. A pixel is dominated by a key when green, or red and blue
together, exceed the other channels by more than 64 of 255. Edge pixels are
visible pixels within 2 px of a fully transparent pixel or of the image border
(the outermost three rows and columns);
the rest of the visible pixels, translucent fills included, are the art itself.
A key's color is spill when it dominates more than 1% of the edge pixels and its
share on the edge is more than three times its share in the art, each key
judged on its own, so pink or purple art is not mistaken for a magenta fringe;
when both keys qualify, the one with the larger edge share is reported. Art so
thin that every visible pixel is on the edge gives nothing to compare, so it is
not judged.
Art drawn mostly in a key's own color hides a fringe of that color, and a
deliberate glow or outline in a key's color looks like spill; the warning says
so. Spill raises an `alpha.chroma-spill` warning that reports the count and the
key.

## Interior alpha

Some generators leave a partly transparent patch in a solid face or a band
around an opaque center. Inspect the central half of the content on each axis
and, separately, the surrounding band inside the central 80%. Leave the outer
10% on each edge out of the band. An `alpha.interior` warning identifies the
center, band, or both when more than 5% of that area's pixels have alpha from
1 through 223. It reports the partial and total pixel counts for the affected
area, its bounding rectangle, and the excluded center rectangle for a band
alone. Fully transparent frame openings and fills with alpha 224–255 do not
contribute to the partial count.

## Tiling seams

An axis may tile instead of stretch; only an axis with a single tiled span is
checked. Tiling repeats the stretch span, so the
span must end where its pattern starts again. When every line of the span
matches the line one period later, for one or more periods of at most half the
span, the span must be a whole number of one of those periods; otherwise a
`tile.<axis>.seam` warning names the shortest period and the nearest
whole-period lengths. A span with no such period wraps cleanly when the step
from its last line to its first is no larger than the tolerance or the largest
step between adjacent lines inside it; a larger jump is a `tile.<axis>.seam`
warning.

## Chroma removal

Generators that cannot return alpha paint the element on a green or magenta
key. Key dominance is how far the key channel leads: `g - max(r, b)` for green,
`min(r, b) - g` for magenta. When no key is given, the key is the one that
dominates (by at least 120) half or more of the border pixels; with neither,
keying fails rather than guessing. Pixels at or above the drop threshold
(default 120) become fully transparent, pixels between the keep threshold
(default 40) and the drop threshold fade linearly, and the rest stay as they
are. Pixels within the despill radius (default 2) of a pixel that is not fully
opaque and that still lean toward the key are despilled: green drops to
`max(r, b)`; red and blue drop by their lead over green. The radius must be a
whole number from 0 to 64.

## Resizing

Generated art is resized to its in-game size before slicing. The area filter
averages every source pixel an output pixel covers, weighted by overlap, in
premultiplied alpha so transparent pixels do not darken edges; when enlarging
it samples the covering source pixel. The nearest filter samples the source
pixel under each output pixel center, for pixel art. A target is a width and
height in whole pixels, one side with the aspect ratio kept, or a positive scale,
never a scale together with a size; anything else is refused rather than
clamped.

A piece drawn on its own, such as a speech-bubble tail, can instead be scaled
so its outline matches another image's. The outline thickness of an image is
measured along five sample lines from each edge. Each walk starts at the first
visible pixel (up to half the line, since a piece such as a tail does not reach
the canvas edge on every line) and passes the anti-aliased ramp (alpha below
224); the first opaque pixel within a quarter of the length gives the stroke
color, the line's center gives the inside color, and the two must differ by
more than 48. Through the stroke's middle, its horizontal run h and vertical
run v count pixels by coverage: each pixel's premultiplied color is projected
onto the line from the nearer background (the inside, or transparency on the
outer side) to the stroke color, a pixel at least half stroke counts whole, and
the pixel where the stroke ends counts by its share. Noise below half the
contrast therefore never cuts a stroke short, and anti-aliased edges count in
part. The perpendicular thickness is `1 / sqrt(1 / h² + 1 / v²)`, so a slanted
side measures like a straight one. The median over the strokes found is the
thickness; fewer than three strokes is no measurement, which is an error. The
scale is the reference thickness divided by the piece's. Resizing can first
crop transparent margins (alpha of 8 or less), and then crops rows and columns
that averaged to full transparency, as normalization does; cropping an image
with nothing visible is an error.

## Pixel grid

Pixel art generated at a large size draws each art pixel as a block of image
pixels, often a fractional or offset block. Along each axis, inside the
content bounds, a boundary is a position where some pair of adjacent lines
differs by more than 24 (premultiplied, alpha included), and a run of
adjacent boundaries (one blurred edge) counts once, at its middle. With at
least six boundaries, the largest whole period from the smaller of 32 and a
third of the length down to 2 scoring at least 0.99 is an exact upscale and
wins. Failing that, every period down to 2 pixels in steps of 0.01 is scored by how closely the boundaries' phases agree (the
length of their mean unit vector). The largest period scoring at least 0.85
is refined to its best score within the next half pixel, and a period within
0.03 of a whole number becomes that number; the mean phase gives the offset.
An axis with no such period has scale 1. A divisor of the true period also
fits, which is why the largest one wins. An axis with fewer than six
boundaries has no grid when at least six pairs of adjacent lines differ
(detail at every pixel merges into a few runs), and is otherwise sparse: when the other axis fit a whole scale, the sparse axis
takes the greatest common divisor of that scale and the spacing between its
own boundaries and the content's ends (art pixels are square), offset to the
content's start, if every boundary is on a whole pixel and the divisor is at
least 2, and otherwise stays at scale 1; when the other axis showed no grid,
neither does the sparse one. When both axes are sparse the grid is
undetermined (scale 1 on both), and the greatest common divisor of every
spacing on both axes, from 2 to 32 and only when there is at least one
boundary and every boundary is on a whole pixel, is reported as the candidate scale: the art
may be upscaled by it or any divisor, or be at its native size. A known
scale (`--pixel-scale`, from 1 to the content size, implying pixel art)
skips the search and only places the grid at the boundaries' mean phase, or
at the content's start when there are none. When the boundaries fit a known
scale below 0.85 on either axis, a `pixel.scale-mismatch` warning lists the
whole scales from 32 down to 2 that every boundary on both axes fits at 0.99 or
better, largest first, or says that none does. When either axis has a grid, the
share of visible pixels differing by more than 24 from the center pixels of
their cell and its neighbors (a fractional grid rounds its boundaries) is the
off-grid share. Inspection with pixel art reports
`pixel.upscaled` with the scale, offset, fit, and native size, adds a
`pixel.off-grid` warning when more than 10% of pixels are off the grid, and
reports `pixel.no-grid` when there is none, or `pixel.grid-undetermined`
with the candidate scale and its divisors when both axes are sparse. Normalization with pixel art
snaps the cropped image to one pixel per cell by sampling each cell's center
(a `snap` step) before resizing, resizes with nearest sampling whatever the
filter, reports the grid findings judged before the snap, with
`pixel.upscaled` saying the art was snapped rather than naming the flag that
snaps it, and does not look for a grid again in the snapped image.

## Normalization

Normalization prepares generated art for the engine in a fixed order: crop
margins, resize to the target, then pick or check insets at the final size. The
crop ignores pixels whose alpha is 8 of 255 or less, so a faint shadow does not
hold it open; after resizing, rows and columns that averaged to full
transparency are cropped as well. With a keep length, it rebuilds a smaller
texture that keeps the fixed segments and the first `keep` lines of each stretch
segment, so a multi-region layout keeps its fixed detail between spans and
reports the rebuilt layout, with every segment shifted. It rebuilds only an
axis whose span was really found (not tiled, no `stretch.<axis>.none` or
`stretch.<axis>.short` fallback), and never an axis that keeps its size (the
height of a three-slice, the width of a vertical three-slice). Noise tolerance accepts spans that
carry texture or shading, which stretching keeps but cutting would lose, so each
axis is verified: rebuilt alone and rendered back at the original size, its
99th-percentile pixel difference must stay within the exact tolerance, not the
noise-raised one. An axis that fails keeps its full span and a
`rebuild.<axis>.lossy` warning reports the difference. Rebuilt layouts keep the
insets verified on the full image. A keep length below 8 adds a
`rebuild.filtering` note, because linear texture filtering blends the kept
lines into their neighbors over about the stretched span divided by twice the
keep length. When inspection reports an error, it returns the resized image
without rebuilding.

Before resizing down, normalization looks for drawn lines the resize will
lose. Area averaging leaves a line about its width divided by the factor of
its contrast, so a line narrower than half the factor fades; nearest sampling
can drop a line narrower than the factor. That width is the limit for each
axis. Along up to five distinct sample lines at 40% to 60% of the cropped image
it walks in from each edge, past the transparent margin and the anti-aliased
ramp (alpha below 224), and no further than a quarter of the length, splitting
the line into segments whose neighbors differ by at most 40 (premultiplied,
alpha included). A segment that reaches the end of the search is the fill,
whether opaque, translucent, or empty. A segment at least as wide as the limit
is a rim, which keeps marking the border, so nothing is reported. Narrower
segments are passed over, so a double stroke still reaches the fill; the first
of them that differs from both neighbors by more than 48 (from the
transparency outside by its alpha) is the line. When at least three of a
side's sample lines reach the fill past such a line, a `resize.thin-lines`
warning names the sides, widths, and factors and asks for lines at least as
thick as the limit or a larger size.

## Content padding

Content padding is where content such as text sits inside the frame: four sizes
in pixels measured from each edge, separate from the slice insets. An ornate
frame's corners can reach far past its border, so the insets can be much larger
than the room content needs. Unless the caller gives it, padding is detected:
five sample lines at 40% to 60% of the content walk outward from its center,
each stopping at the first step between neighboring pixels larger than 16 or
twice the axis's matching tolerance, and each side takes the median stop. A
smooth fill or gradient never stops a walk; the frame's inner edge does. A walk
that reaches the image edge gives zero padding on that side.

Padding is part of the layout, so it travels with it through every transform
and target. On an axis that resizes it stays within the fixed segments at each
edge, so it never changes with size: detected padding that would reach into a
stretch span is clamped to the fixed edge with a `padding.clamped` note, and
given padding past the fixed edge is a `padding.invalid` error, as is padding
that is not whole and non-negative or leaves no content area at least one pixel
wide. Rejected padding is reported but kept out of the layout. A target refuses a layout whose padding does not fit the image or reaches
past the fixed segments at an edge.

The Phaser target records it in the frame as `"slicewright": { "contentPadding":
… }`, which Phaser keeps in `frame.customData`, and its usage names that path.
The CSS target sets `border-width` to the padding, which sizes the content box,
and `border-image-width` to the insets, so the art still draws at its slices;
the minimum size on every resizable axis holds both. The atlas check refuses padding that does not fit
the frame or reaches past the fixed segments its `scale9Borders` leave
(`atlas.padding-invalid`). The preview outlines the content box on the
guides cell.

## Set comparison

A comparison takes two or more images and checks that they agree. States of one
element (normal, hover, pressed, disabled) swap in place in one NineSlice or
element, so they must have the same size (`compare.size`) and the same slice
mode (`compare.mode`) and tile the same axes (`compare.tile`), because Phaser
takes tiling only when the NineSlice is created; all three are errors. Each state is inspected on its own; detected
insets or content padding that differ between states by more than the slack
(1 px by default, a whole number of pixels) are a `compare.insets` or
`compare.padding` warning, because the corners would jump or the text would
move when the states swap. When the states agree on size, mode, and tiling, every state
is inspected again with the shared insets, the largest inset on each side, keeping
the tiling it detected, and a
state that then has an error finding is a `compare.shared-insets` error: no one
set of insets fits every state. States are compared by detected insets and padding, never given ones, and
compare single-region layouts only, since
shared insets cannot describe several stretch regions per axis. A matching set (a dialog, a button, and a bar)
has pieces of different sizes and slices, so only their line weight is compared.
For both kinds, outlines are measured as for resizing, and when the thickest
exceeds the thinnest by more than 1 px and by more than a quarter, that is a
`compare.outline` warning; pieces without a measurable outline, even all of
them, are named in a `compare.outline-missing` note. The comparison fails when any of its own
findings or any piece's inspection is an error.

## Preview sheet

A preview sheet renders the layout at several sizes on one PNG over a
checkerboard: the source with flexible segments tinted, the source size, the
minimum size, wide and tall (each only when that axis can resize), and doubled
on the axes that can resize, then a diagnostics cell when findings mark a place
(see Preview diagnostics). Cells sit in rows that wrap before a cell would
cross the maximum width (2048 px by default); a cell wider than that sits alone
in its row. The caller can choose cells, which keep this order, and zoom every
cell by a whole number from 1 to 8, repeating each pixel, so small art stays
inspectable in an image viewer. Asking for a cell the layout cannot show (wide
when the width never resizes, or tall when the height never does) is an error
saying why each is missing, and so is a sheet over 16384 px on a side or 64
megapixels, which is refused before anything renders. Asking for a diagnostics
cell when no finding marks a place leaves that cell out, writes the rest of
the sheet (the default cells, when diagnostics was the only cell requested),
and reports the omission and its reason. Repeating a cell name selects or
omits it only once. Callers can construct a `PreviewSheet` with just its raster,
cells, and markers. `renderPreviewSheet` always supplies an `omitted` array,
including an empty array when it renders all requested cells.
Rendering samples the nearest source pixel. Fixed
segments keep their size and the flexible segments share the rest in proportion
to their source size. A tiled segment repeats a whole number of tiles, the
segment length divided by the source length rounded down and at least one, each
scaled to fill the segment, as Phaser does; the renderer can round to the
nearest count instead, to compare with CSS `round`. A size below the fixed segments is
raised to them; a requested size must be a whole, non-negative number of pixels.

`inspect` and `preview` accept an optional `--target-size WIDTHxHEIGHT` in
unzoomed pixels. Each dimension must be a non-negative safe integer. Both
reports include `targetSize` with `requested`, `rendered`, and `fits`. A fixed
axis keeps its source length, and a flexible axis needs at least its fixed
segments and one pixel overall. A mismatch produces a `size.target-mismatch`
error. The finding's details include `requested`, `rendered`, and `minSize`.
The report and the finding both give the smallest renderable display size in
`minSize`, including one pixel on an axis with no fixed segments.
Inspect returns 1 for this finding, so it is the command that gates a size
check. Preview still writes the sheet, reports the mismatch in its JSON, and
exits 0. With a target size, the default sheet also includes
a `target` cell at the rendered size before diagnostics. An explicit cell list
can select or omit it. Asking for the target cell without a target size is a
usage error. The usual zoom and sheet limits apply.

## Atlas frame previews

`preview <atlas.json> --frame <name> --out <sheet.png>` opens one frame from
a Phaser JSON Hash or JSON Array atlas. Frame names match exactly. The texture
comes from `meta.image`, relative to the atlas, or from an explicit `--image`.
The sheet uses the frame's pixels in local coordinates, including for guides,
target sizes and diagnostic markers. Sliced frames use their stored borders,
slice orientation, tiling and content padding. A plain frame has two fixed
axes. An explicit layout or slice geometry can be tried on the cropped pixels
using the same options as a PNG preview.

The JSON report identifies the atlas, texture and frame. A renderable frame
with inspection findings still produces a preview. A missing or ambiguous
frame, rotation or trimming, or invalid frame geometry is an input error
before writing a sheet. A missing frame names the requested frame and lists
up to eight distinct available names in atlas order. If more names exist,
the message gives the number left out. Names in frame errors are individually quoted and
control characters are escaped. The preview protects the atlas, texture and supplied
layout from being overwritten by the output. Watching follows the atlas, its
current texture and any supplied layout across edits, including a change to
`meta.image`.

## Preview diagnostics

A preview sheet given a report's findings adds a diagnostics cell at the
source size, after the other cells, when any finding marks a place: the source
dimmed halfway toward gray (alpha at least 96 so empty areas show), with the
first differing pair of columns or rows of a `stretch.<axis>.nonuniform`
finding and the first and last line of the tiled span of a `tile.<axis>.seam`
finding drawn in red, and the partly transparent pixels (alpha above 0 and
below 224) inside the affected area of an `alpha.interior` finding in yellow.
For a band alone, the excluded center stays unmarked. Each marker is drawn
over the ones before it. Without such a finding the cell does not
exist. Asking for it then leaves the cell out rather than failing: the
sheet is still written, and the preview report lists the omitted cell and
why. When diagnostics was the only requested cell, the sheet uses the default
cells instead. The preview command passes its
inspection findings and lists each marker's code, kind, and count.

## Phaser scale9Borders

Phaser 4 reads a frame's `scale9Borders` as the stretchable center rectangle:
`x = left`, `y = top`, `w = width - left - right`, `h = height - top - bottom`.
Phaser treats a frame as a three-slice when `y` is zero and `h` equals the frame
height. slicewright converts both ways and writes a single-frame JSON Hash atlas,
untrimmed and unrotated, that `this.load.atlas` accepts. The Phaser target adds
the `this.load.atlas` and `nineslice` calls, passing `tileX` and `tileY` for
tiled axes, because Phaser reads tiling only from the constructor. Phaser resolves the image and
atlas URLs in `this.load.atlas` against its loader path rather than the atlas
file, so the call uses paths from where the game is served (the working
directory, from the CLI) while the atlas keeps the image path relative to
itself. Phaser has no vertical three-slice, so it is emulated.

The emulated vertical three-slice records its shape in the frame as
`"slicewright": { "shape": "three-vertical" }`, which Phaser keeps in
`frame.customData`. A frame with a tiled axis records it as `"slicewright": {
"tile": { "x": …, "y": … } }`; Phaser ignores it, but the atlas check inspects
those axes as tiled and packing carries the flags into its usage.

Because Phaser reads borders spanning the full height as its own three-slice, a
layout whose height stretches as one full-height span (zero top and bottom
insets on a resizable axis) cannot be encoded and is a `target.unsupported`
error for the Phaser target. A multi-region layout does not get that error:
CSS cannot export it either, so the finding is the multi-region one. The usage
keeps guidance such as a fixed size in a JavaScript comment.

## Targets

A target turns a layout into an engine's files. Each target declares the shapes
it represents natively, the shapes it can only emulate, and whether it tiles
per axis, both axes together, or not at all. Emulation exports the fixed axis
with zero insets, so the engine would stretch it, and a `target.emulated`
finding tells the caller to keep that axis at its source size. A shape the
target can neither represent nor emulate is a `target.unsupported` error and
writes no files, and so is a layout that never resizes (`target.fixed`), since
every target would stretch zero-inset art. A multi-region layout is that shape
for every current target. Its error names the target, says that no other
target can export it either, and repeats the `regions.multi` remedy: a
nine-slice when both axes still resize, a three-slice when only the width
does, and a vertical three-slice when only the height does, including the
`--mode` flag when the body is not a nine-slice. Any other
unsupported shape says to
export it to a target that can, or to re-slice it as a nine-slice. Tiling the
target cannot express is a `target.tile` warning, and so is a target whose tile
count differs from the
layout's rule of rounding down (CSS `round` takes the nearest whole number). Each target also
has a status: `verified` targets are rendered in the real engine by the engine
check, and an `experimental` target follows the documented format without being
run, which a `target.experimental` finding states on every export. The verified
targets are `phaser` and `css`; `unity`, `defold`, and `godot` are experimental.
Each target also declares the file names an export may write for its name, so a
build can check them for collisions before writing anything.

The layout and the image must have the same size; a target refuses a layout
built for another size, as the renderer does.

## CSS border-image

The CSS target writes a class with `border-image-slice` set to the insets plus
`fill`, matching `border-width` in pixels, and `border-image-repeat` of
`stretch` or, for a tiled axis, `round` (whole tiles scaled to fit). The usage
links the stylesheet from the same served path the Phaser usage loads from.
URLs the targets emit percent-encode each path component, so a name such as
`button#blue.png` stays one file; the atlas keeps the plain file path. `round`
takes the nearest whole number of tiles rather than rounding down, so a tiled
CSS export carries a `target.tile` warning. A
three-slice fixes the height and a vertical three-slice fixes the width; any
other layout sets the minimum width and height. CSS cannot express more than
one region per axis.

## Experimental targets

Three targets follow their engine's documented format but are not rendered by
the engine check, so each is `experimental`. Each represents a nine-slice
natively and emulates both three-slices with zero insets on the fixed axis;
none exports multiple regions. Their usage text names the asset and repeats
the content padding when there is one.

Unity takes the border as a `Vector4` in its own order, `x = left`,
`y = bottom`, `z = right`, `w = top`, for `TextureImporter.spriteBorder` or the
Sprite Editor. The Unity target writes no file and never touches a `.meta`
file: its usage prints the vector and editor-script lines that set it and
reimport the texture, and the Sliced or, for a tiled axis, Tiled draw mode. Unity tiles both axes
together and clips the last tile instead of fitting whole tiles, so a tiled
export also carries a `target.tile` warning.

Defold takes `slice9` as left, top, right, bottom on a sprite component (Size
Mode Manual, trimming off) or a GUI box node (Size Mode Manual), and cannot
tile. The Defold target writes no file: its usage prints `slice9` in the
component file format, a `go.set` call on the sprite's `slice` property, and GUI
calls that set the node's size mode to manual and its `slice9`.

Godot 4 takes texture margins for `StyleBoxTexture` and patch margins for
`NinePatchRect`, with an axis stretch mode per axis: 0 stretches and 2 (tile
fit) tiles whole tiles scaled to fit, which may pick another count than the
layout's rounding down, so a tiled export carries a `target.tile` warning. The
Godot target writes `<name>.tres`, a `StyleBoxTexture` resource whose texture is
the image reference when it starts with `res://`, and otherwise `res://` plus
the image's path from where the command runs, taken as the project root, with content margins from the content padding; its usage prints the
same values as `NinePatchRect` properties. A texture path that leaves the
project, through a `..` segment, a drive, or an absolute path, is still written
but carries a `target.image-ref` warning asking to run from the project root or
give a `res://` image reference.

## Atlas frames

An atlas check reads a Phaser JSON Hash or JSON Array atlas and validates every
frame that has `scale9Borders`, or only the named frame. A trimmed frame is an
error because Phaser's NineSlice does not support trimming. A rotated frame is a
warning. A frame rectangle that is not whole pixels or lies outside the image
is an `atlas.frame-outside-image` error. Borders outside the frame are an error. Each frame's pixels are then
inspected with its borders as explicit insets: borders spanning the full height
inspect as a three-slice. Borders spanning the full width are an ordinary
nine-slice whose columns must match, unless the frame carries
`"slicewright": { "shape": "three-vertical" }`, which the Phaser target writes
for its emulated vertical three-slice. A frame carrying that marker without
full-width borders is an `atlas.marker-mismatch` error, because Phaser would
still render it as a nine-slice.

## Aseprite slices

An Aseprite sheet, the JSON that `aseprite --sheet --data --list-slices`
writes, is told apart from a Phaser atlas by a `meta.app` that names Aseprite
or a `meta.slices` list. Its slices are checked instead of `scale9Borders`:
every slice that has a nine-slice `center` in any key, or only the named slice.
A key holds from its frame until the next key's frame, so each frame it covers
is checked on its own; a key starting past the last frame is an
`aseprite.frame-missing` error, and a key with zero width or height hides the
slice, so the frames it covers are skipped. A key's `bounds` lie on the sprite canvas and
map into the sheet through the frame's position, any inner padding (the
frame's border around its `spriteSourceSize`, which must be even), and, for a
trimmed frame, its `spriteSourceSize`, which a trimmed frame must have
(`aseprite.bounds-outside-frame` otherwise, as is an uneven or negative inner
padding, a `spriteSourceSize` that leaves the sprite canvas, or a `sourceSize`
that is not a whole-pixel size with a positive width and height); every slice
needs at least one key, and a slice with two keys at one frame is an
`aseprite.key-duplicate` error; a frame or `spriteSourceSize` that is not a whole-pixel
rectangle with a positive size, a frame that reaches past the image, or bounds
that map outside the image, is
an `atlas.frame-outside-image` error. Bounds that are not a whole-pixel rectangle with a positive
size are `aseprite.bounds-invalid`, bounds past the kept frame are
`aseprite.bounds-outside-frame`, a rotated frame is `aseprite.rotated`, and a
center that does not lie inside its bounds with a positive size is
`aseprite.center-invalid`, all errors. A whole-pixel coordinate or size is an
integer of magnitude at most 2147483647, so rectangle sums stay exact. The center, relative to the bounds,
becomes the insets, which are reported with the bounds and the pivot. The
slice's pixels are inspected with them as explicit insets: a center spanning
the full height inspects as a three-slice, as in Phaser, and one spanning the
full width as a vertical three-slice. A slice without a
center in any key has only its bounds checked, noted as `aseprite.no-center`.
When no slice is named and some slice has a center, each slice left out for
having none is listed as an `aseprite.no-center` note on the sheet, so no slice
is dropped silently.

## Atlas packing

Packing combines frames from several atlases, usually the one-frame atlases
that `normalize` and `export` write, into one image and one JSON Hash atlas so
a game loads a matching set with a single `this.load.atlas` call. An input may
also be a plain PNG, packed as one frame without borders named after the file,
such as a speech-bubble tail. Every frame
keeps its pixels exactly, untrimmed and unrotated, with its `scale9Borders` and
slicewright data; frames without borders pack as plain sprites, which the
usage adds with `this.add.image`. Frames go on
shelves, tallest first, in a sheet about as wide as it is tall. Each frame is
surrounded by its own outermost pixels repeated outward (`extrude`, 1 px by
default), so linear filtering at the frame edge never samples a neighbor, and
then by transparent spacing (2 px by default); both are whole numbers from 0 to
64. Frame names must be unique across the inputs, and a trimmed, rotated, or
fractional input frame is refused, because its pixels cannot be copied as they
render.
The packed atlas gets the same check as any other atlas, and an error in it
fails the command. Its usage loads the atlas once and creates each frame's NineSlice with its tiling
flags. Because CSS `border-image` cannot address part of an image, the packed
CSS is one stylesheet with a class per frame that still points at each frame's
own image, and a frame that is only part of its image has no CSS class; with no
class at all, no stylesheet is written. Packing refuses to write over an input
atlas, its image, or the stylesheet beside it, comparing existing files by their
real path, and refuses an image path that is also its own atlas or, with a
stylesheet, its stylesheet, even when they differ only in letter case.
A packed image path ending in `.json` (case insensitive) is refused before
writing any file. The error points to a PNG path and explains that packing
writes the companion JSON atlas automatically.

## Build manifest

A build manifest lists the pieces of a set in one JSON file. Each piece gets
a PNG and a one-frame atlas before the pieces are packed into one atlas.
Omitting `kind`, or giving `"kind": "slice"`, uses slice normalization and
the requested target exports. A piece with `"kind": "sprite"`, such as a
speech-bubble tail, keeps its full source canvas and every RGBA pixel by
default. It can explicitly request `crop`, `width`, `height`, `scale`, and
`filter` using the same image preparation as sliced pieces. Its frame in
both atlases has no `scale9Borders` or slicewright data. The pack usage draws
it with `this.add.image`, and packed CSS skips it. The sprite report identifies
its kind and the preparation steps it took. Slice settings and slice state
groups require sliced pieces. The per-piece target for a plain sprite is Phaser.
The manifest's shape is validated before anything is read or written, with
unknown keys refused so a misspelled setting is not ignored (a `$schema` key
is allowed for editors and otherwise ignored), and so is what the
shape cannot say: piece names, which default to the input's file
name, and the pack name must be plain file names, piece names must be unique
ignoring letter case, a piece gives a scale or a size but not both and not
insets with multiple regions, insets and
padding use the command-line syntax, every target exists, and no path or name
holds a NUL character. A bad manifest
is a usage error. The package publishes the manifest's JSON Schema (draft
2020-12) as `schema/build-manifest.schema.json`, generated from the same type
that validates manifests. Paths in the manifest are relative to it; the pieces go to a
`pieces` directory beside the packed PNG unless the manifest names another. A
sliced piece takes the same normalization settings as the normalize command. A build
refuses to write over any piece's input or the manifest, and refuses two
outputs at one path (a piece named like the pack in the pack's directory),
counting its own stylesheets when it writes them and every file a piece's
targets declare, such as a Godot `.tres`, or an output that is also a directory another output
goes into or an existing directory, or an output under an existing file (also through a symlinked parent),
comparing real paths without letter case (a new file by its directory's real
path, and a dangling symlink by where it points) and existing files by device
and inode, so a hard link to an input is refused too, before it writes
anything it can name ahead. The packed atlas is checked with the most lenient matching any
sliced piece used, since each already passed its own settings and packing
copies its pixels exactly, and its stylesheet findings are reported. When a
piece fails its inspection or export, nothing is packed and the build fails;
otherwise the build fails exactly when the pack fails. Watching builds once,
then again whenever the manifest or a piece's input changes, reading the
manifest anew each time, and keeps watching after a failed build. A piece's
input that does not exist is a build error naming the piece before anything is
written. The build report gives every file path relative to the manifest's
directory, as the manifest gives them, keeping a path on another drive
absolute. Each piece's export in the report carries the target's
usage text with its files, so a target that writes no file, such as Unity or
Defold, still reports its values. A piece in a
directory that does not exist yet is watched through its nearest existing
ancestor until the directory appears, and an event that names no file rebuilds
only when a watched file's modification time changed. A watched file that
changed while a build ran starts another build. When the watch is interrupted,
its exit status is that of the last build: a failed build exits 1, and a bad
manifest or a build error exits 2. A symlinked input is
watched both where the link is and where it points, a dangling one (a link at
any component of its path) where it will point, and a watched directory replaced as a whole rebuilds and is
watched anew.

## Build target sizes

Each build piece can list required display sizes in `targetSizes`, for example
`["120x48", "48x32"]`. Each entry uses the `--target-size` syntax of two
non-negative safe integers in pixels separated by `x` or `X`. An invalid
entry is a manifest usage error. An omitted or empty list adds no requirements.

The build checks every requested size against the final piece after crop,
resize, stretch-span rebuilding and any group shared insets. Flexible axes
keep their fixed segments and render at least one pixel. Fully fixed axes
keep their prepared length. A plain sprite has two fixed axes. For a declared
list, the piece report lists the requested and rendered sizes and whether
each fits, in manifest order. Each mismatch adds a `size.target-mismatch`
error naming the piece, requested size, rendered size and minimum display
size. A mismatch on a `kind: "sprite"` piece explains that every target must
match its one prepared size. `width`, `height`, or `scale` can change that size
during preparation. Any
mismatch fails the build with exit code 1 and skips the packed
outputs. Watching reads the sizes again when the manifest changes.

## Watching

Build, inspect, and preview can watch their inputs: they run once, then again
whenever a file the run read changes, printing one JSON line per run, until
interrupted. A build watches its manifest and every piece's input. Inspect and
preview watch the image and, when supplied, the `--layout` JSON file. Editing
either file reruns the command and preview rewrites its sheet. Each run names
its inputs before reading them, so a change during the run starts another.
A run that fails before naming its inputs keeps watching the files of the
previous run, or the command's initial inputs on the first run. A run that
throws prints the command's input with `ok: false` and the error, and the
watch goes on. Inputs are watched as for builds (see Build manifest): through
their directories, missing directories through the nearest existing ancestor,
symlinks where they are and where they point, and a replaced directory anew;
an event that names no file runs again only when a watched file's state
changed, and changes settle for 100 ms first. A 250 ms fallback also compares
watched files by existence, inode, size, nanosecond modification time and change
time, recovering lost filesystem notifications including immediate saves after
watch registration and replacements with preserved modification times. This is
metadata observation, not content hashing: a change invisible to all those
fields is not guaranteed to be detected. Only changed watched files trigger the
fallback; idle inputs do not repeatedly rebuild. Both timers and all directory
watchers close on interrupt/abort, including an abort from inside a run. When the
watch stops, its exit status is that of the last run: 1 when inspect or build
failed its findings, 2 when the run threw. A preview writes its sheet whatever
the findings, so only an error fails it.

## Build groups

A build manifest can name groups of pieces that are states of one element
(normal, hover, pressed). Each group has a unique name and at least two piece
names; every name must be a piece, a piece belongs to at most one group, and a
grouped piece gives neither insets nor padding nor multi regions, since states
are compared by detected single-region geometry. A member of a group with
`sharedInsets` gives neither a scale nor a size, since the shared insets are
measured on normalized pixels that a resize would shift per state. After every piece is
normalized, and before anything is written, each group's normalized images
are compared as states (see Set comparison) with the group's slack (1 px by
default) and the first member's matching settings; members whose own
normalization exported different slice modes or tile axes add a
`build.group-layout` error, since their frames could not swap in one slice.
With `sharedInsets`, a group whose comparison passed normalizes each member
again from its source with the shared insets (each side the largest of the
members' normalized insets, which `keep` leaves as verified) and the slice
mode and tile axes it resolved the first time, and that result is what is written and packed; a member that
then has an error finding adds a `build.group-shared-insets` error, and
members that then differ in size add a `build.group-size` error. The report lists each group's pieces, shared insets, whether they were
applied, and findings. A group that fails fails the build, and nothing is
packed, as when a piece fails.

## Command reference

`docs/commands.md` is the help of the program and of every command, in the order
the program defines them, as gunshi's `generate()` renders it with the options
the CLI runs with, so the page reads exactly like `--help` outside agent mode.
`pnpm docs:commands` rewrites it from the definitions, and a test fails while
the page differs from what that would write, ignoring line endings. The page
names no version, so a release alone does not make it stale; a change to a
command, an option, or the help format does.

## Command-line arguments

A number option takes a negative value written either as `--tolerance=-1` or
as `--tolerance -1`. The argument parser would read a separate `-1` as a short
option and leave the flag without a value, so a negative number that follows
a flag taking a number is joined to that flag first; the command then
validates the value like any other. A number flag with nothing after it, or
followed by another option, is refused with a message naming the flag. Other
flags and everything after `--` are passed through unchanged.

Some flags also answer to a clearer second name, and both stay supported:
`key --keep-below` is `--keep` and `--drop-above` is `--drop` (the key
dominance kept opaque and cleared), and `compare --as` is `--kind` (whether the
PNGs are states or a set). The original name keeps its default when neither is
given; giving both names of one flag is a usage error rather than one of the
values being silently dropped.

Help lists a command's own options first and `--help` and `--version` last,
gives a negated flag such as `--no-crop` its own description, and shows
examples for the program and for every command. The program's help lists the
commands without a row for itself, each with the options the parser requires
and its arguments (`normalize --out <out> <input>`). A command's usage line
reads `slicewright <command> [options] <input>`, since options are optional to
name the command, followed by the options the parser requires
(`slicewright normalize [options] --out <out> <input>`). An option that takes a
value shows it as `<name>`, and an option the command needs, by the parser or
by the command itself (`prompt --kind` and `--style`), ends with `(required)`,
as in agent mode. Help ends with the exit codes the command can end with (every code for
the program), the same ones the command catalog lists.

The `targets` command prints an object whose `targets` field lists every
target, so the report can grow fields as the other commands' reports do.

## Error messages

A usage error names the fix rather than the parser's wording. A missing
required flag or argument names the command and the flag (`normalize needs
--out <value>`), a value outside a flag's choices lists the choices with the
closest one when the value looks like a typo, a value of the wrong type names
the type, an unknown option suggests the closest option of that command, and
an unknown command suggests the closest command and lists them all; each
flag error also points at the command's `--help`. An unknown option takes the
next word as its value, so when a known command is named, an unknown option is
the only message: the word it took is not also reported as an unknown command
or a missing argument (`slicewright --bogus inspect x.png` says only `Unknown
option --bogus for inspect`). An extra argument a command does not take is
named as such (`slicewright inspect a.png b.png` says only `Unexpected
argument "b.png" for inspect`) and points at the command's `--help`, instead
of running with the words it does take. A command that takes any number of
arguments (`pack`, `compare`) keeps them, and `complete` still names a
missing, unknown, or extra shell itself. A name counts as a typo of
another within an edit distance of a third of the longer name (at least one
edit), where swapping two neighboring letters is one edit, ignoring letter
case. A `--cells` value that is not a known cell name is refused the same
way, with the closest cell name when the value looks like a typo. A build manifest reports every problem at once, each with its path:
an unknown key with the closest allowed key at that place and the list of
allowed keys, a missing required key, a value outside its choices with the
choices, and any other mismatch with the expected type in words. A layout file
that is neither a layout nor a report holding one says what it should be and
lists its first three problems the same way. A JSON file that does not parse
(a layout, a `--from` report, an atlas, or a build manifest) is named with the
parser's reason (`--layout x.json is not valid JSON (<reason>).`). `prompt`
without `--kind` or `--style` names only what is missing, listing the element
kinds only when `--kind` is. An input file that does not exist
is named as such (`<path> does not exist.`): a build names the piece
(`pieces[0].input`), a layout file names `--layout`, and an atlas whose image
is missing names its `meta.image`. A target name that is not a target suggests
the closest one, on the command line and in a manifest, and a flag with a
second name is named as it was given. Errors that are not parser,
manifest-shape, or missing-file errors keep their own messages.

## Output files

Every command that writes a file creates the missing parent directories of
that file first, so an output path inside a folder that does not exist yet
works the same for `normalize`, `preview`, `key`, `resize`, `frame`, `export`,
`pack`, `build`, and `browser-report`. A written file that refers to an image,
such as an atlas or a target export, uses the image's path from the file's own
directory with forward slashes, unless an image reference is given. Two
Windows drives have no relative path, so rather than write an absolute or
broken reference the command refuses with a usage error asking for
`--image-ref`, before writing anything, and a packed stylesheet gives that
frame no class, with a `pack.css-skipped` warning.

## Command catalog

`slicewright commands` prints, as JSON, every command with its usage line,
positional arguments (required as the parser treats them: a single one unless it
is marked optional or has a default, a repeated one only when marked), options,
the exit codes it can end with, and its example command lines; `slicewright
commands <name>` prints only that command, and an unknown name is a usage error
that suggests the closest command. The catalog is built from the same command
definitions the argument parser runs, so it cannot drift from the CLI. It also
describes `complete`, which the completion plugin runs: its one argument is
the shell, it exits 0 or 2, and its stdout is a script, not JSON, as the
catalog's top-level output note says. Each
option lists its flag (`--tolerance`), its key, type (`string`, `number`,
`boolean`, `enum`), whether it is required (by the parser or, like `prompt
--kind` and `--style`, by the command itself), its default (`null` when it has
none), its choices (`null` unless it is an enum), its description, whether
`--no-<key>` turns it off, its one-letter short form, and its second names: a
flag such as `--keep-below` names the flag it stands for in `aliasOf`, and that
flag lists it in `aliases`. The top level gives the program version, the meaning
of exit codes 0, 1, and 2, and the rule that stdout carries JSON only (a script for `complete`). Exit code
1 is listed only for the commands where a finding or a failing report can
produce it.

## Generation prompts

A prompt plan turns a UI kind (button, panel, dialog, bar, bar fill, tooltip,
bubble, bubble tail, frame), a style, and a background choice into a
generation prompt. The prompt asks for a
flat, front-facing element that fills the canvas, decoration only in the
corners (the end caps for a bar), edges that are plain bands with no pattern,
grain, or texture running along them (a rope or vine edge can neither stretch nor tile cleanly
when a model draws it), a plain center, no text or icons, and the requested
background. Bars are planned as three-slices. A bar fill is the part of a
progress bar drawn inside the track: a three-slice strip with no frame of its
own and short, simple ends, because it is drawn at any length down to its two
ends, sized afterwards to the track's content height. A speech bubble is planned
as a nine-slice body with an even outline and no tail, and its tail as a
separate sprite (a plan mode of `sprite`, never stretched) outlined on its sides
with a straight, unoutlined cut across its top, so it can overlap the body's
bottom outline; its follow-up steps match its outline to the body's instead of
inspecting it. The plan lists what to avoid and
the follow-up steps: remove the background, inspect, and preview.

## Prompt corrections

A prompt plan can start from an earlier report, the JSON that inspect,
normalize, compare, or build printed for the last attempt. The report must be
an object whose `findings` each carry a `code` and a `severity`, or a build
report (pieces but no top-level findings), whose piece is named or is its
only piece; anything else is a usage error. A report with top-level findings,
such as a compare report, is read whole, and naming a piece adds that piece's
findings after the report's own. Codes are looked up as the table's own
entries, so a code such as `constructor` adds nothing. Each warning or error whose code has a correction adds one
line, once, in finding order; an axis code (`.x.` or `.y.`) names the top and
bottom edges and columns for x, the left and right edges and rows for y. Info
findings add nothing, except `regions.multi`: it adds one correction even
though it is info, telling the artist to keep the fixed detail, such as a crest
or a tail, out of the image and draw it afterwards as its own sprite. When that
finding's `details` record nonnegative integer stretch counts `x` and `y` and
at least one is greater than one, the body is the one the finding names: a
nine-slice when both axes still resize, a three-slice when only the width does,
and a vertical three-slice when only the height does. Without those counts the
correction names all three. The correction does not name a CLI flag; the
finding does. Codes
about how the art is sliced, packed, or exported, not how it is drawn, such as
`target.unsupported`, add nothing. The lines are appended to the prompt under
"Corrections from the previous attempt:" and listed as `corrections`, empty
when nothing applies.

## Agent mode

When an AI coding agent runs the CLI, `--help` is concise and plain. Detection is
gunshi's `getAgentProfile()`, which reads the environment the agent sets (for
example Claude Code, Codex, Cursor, or Gemini CLI), and a non-empty
`AI_AGENT=<name>` turns it on for any other agent. `SLICEWRIGHT_AGENT=1` (or
`true`) turns agent mode on and `SLICEWRIGHT_AGENT=0` (or `false`) turns it off
whatever was detected; any other value leaves detection in charge. In agent mode
the program's help is its version and description, a usage line, one line per
command, and a note that reports use JSON and `complete` prints a shell script,
with exit codes 0, 1, and 2. A
command's help is its description, a usage line, one line per positional
argument, one line per option with its value type or enum choices, whether it is
required (by the parser or by the command itself, as for `prompt --kind`), its
default, and `--[no-]<key>` for a negatable flag, then its examples, including
their explanatory comments and the sample JSON manifest in `build --help`.
The closing note lists the exit codes that command can end with. Agent help
omits the banner and the `-h`/`-v` rows. The command list and command help include
`complete`, whose note says its stdout is the completion script. Help and
error messages on stderr carry no ANSI escape codes in agent mode. Command
output, the JSON on stdout, and exit codes are the same in both modes.

## Shell completion

`slicewright complete <shell>` prints a completion script for `bash`, `zsh`,
`fish`, or `powershell` on stdout; it is the one command whose stdout is not
JSON. The script runs the same Node binary and CLI file that printed it and asks
`slicewright complete -- <words>` for candidates, one `value<TAB>description`
line each, then a `:<directive>` line. Commands and options complete with their
descriptions. An enum option completes its choices, `--target` completes the
target names after any already in its comma-separated list, and `commands`
completes command names. Arguments that name a file complete paths relative to
the word typed so far: directories with a trailing `/`, and files with the
argument's extension (`.png` for images, `.json` for atlases, layouts, reports,
and manifests, both for `pack` inputs); `browser-report <input>` and `export
--out-dir` complete directories only. A symbolic link counts as what it points
to. Hidden entries appear only when the typed name starts with a
dot. Other arguments, such as numbers, get no candidates. `complete` without a
shell, with an unknown shell, or with more than one word is a usage error (exit
2) that lists the shells. `complete` is listed in the command catalog and the
agent-mode help like the other commands, marked as printing a script.

## Browser UI verification

The optional `slicewright/browser` library entry point works with a consumer's
Playwright page; it does not launch a browser, own the test runner, or import
browser tooling through the core entry point. `domTarget` binds main-frame
locators and `regionTarget` binds an asynchronous measurement callback, with an
optional preparation callback for application readiness and scrolling. Both
expose the same `measure`, `hover`, `press`, `release`, `click`, and `capture`
operations. Measurements use main-page viewport CSS pixels, including Canvas
regions; backing-store pixels and device pixel ratio are not CSS coordinates.
Bounds are finite rectangles, and the target has positive width and height.

The caller explicitly supplies a content box and named content bounds, with
optional text and text bounds. DOM bindings read text-node Range rectangles;
Canvas callers can supply rectangles from the text metrics used to paint.
These describe declared regions, not inferred text areas, OCR, or proof that a
glyph is unobscured. Nested frames require an explicit region binding expressed
in main-page coordinates. Invalid measurements or configurations are rejected.

Pointer actions measure the target afresh and use real mouse input at its
center, rejecting centers outside the viewport. `press` moves and presses;
`release` releases at the current pointer without recentering. Actions do not
set application state or claim that an event was delivered. The consumer waits
for application readiness and asserts the visible result of the interaction.
Capture encloses the measured bounds at integer CSS-pixel edges and produces a
straight-alpha RGBA snapshot at one pixel per CSS pixel. It accounts for page
scroll, checks geometry and scroll again after capture, and rejects movement or
truncated captures instead of pairing old measurements with new pixels.

`checkSnapshot` returns structured findings and an `ok` result. A pixel reference
compares premultiplied RGBA differences; mean, p99, and maximum tolerances default
to zero, and a custom tolerance supplies all three. `changedFrom` requires an
actual visible pixel change from a same-size snapshot. A separate
`stableGeometry` reference compares target size and target-relative content
geometry with a finite nonnegative tolerance, so scrolling alone is not a
layout failure and state colors may change while geometry stays stable.
Requested text checks compare exact text for each named content item.
`contentFits` requires a declared content box and nonempty named content, checks
the content box inside the target, checks content bounds inside that box, and
checks any supplied text bounds inside both the item's bounds and the content
box. Missing instrumentation, text mismatches, overflow, changed geometry,
unexpected pixels, and unchanged pixels each produce error findings. Without
text bounds, fit checks cover only the supplied boxes. Pixel comparisons with
different raster sizes fail explicitly.

The artifact writer saves actual, optional expected, and available difference
PNGs with a JSON report and measurements. It does not approve or overwrite a
baseline automatically. A clean consumer installed from the packed package
must run the same interaction and verification scenario against HTML/CSS and
Canvas, including narrow and wide viewports, scrolling, and device pixel ratios
one and two. Real input must produce hover, pressed, and activation results;
missing handlers, stale painting, shifted content, clipped text, and an input
intercepting overlay must be demonstrated as failing cases. The consumer uses
the public entry point without importing repository source or copying private
tool implementations.

## Playwright Test integration

The optional `slicewright/playwright` entry point exports an extended Playwright
`expect` and the `toMatchUI` matcher for consumers extending their own expect.
The matcher accepts a `BrowserTarget`, `BrowserCheckOptions`, and optional
`timeout` and `intervals`. It runs inside an active Playwright Test and uses only
the target's capture operation and the existing snapshot checker. It never
performs or repeats pointer or keyboard actions. Core and browser entry points
remain usable without `@playwright/test` installed; importing
`slicewright/playwright` without it fails with an error that names the missing
peer and the command that installs it.

A valid mismatching observation is captured and checked again until the
expectation succeeds or Playwright exhausts its polling budget. An interval
that cannot fit before the deadline can end polling early. The default timeout is the active
expect configuration, with 5000 ms as fallback, and Playwright's remaining test
budget still applies. An explicit timeout overrides that default. Timeout and
polling intervals must be finite and positive; an interval list is nonempty.
Zero timeout is rejected instead of disabling the assertion deadline. Capture
and validation exceptions fail immediately, retain their diagnostic cause, and
cannot satisfy a negated assertion. A negated matcher succeeds only after a
valid observation fails the supplied UI checks. Native soft assertions record
the failure and allow the test to continue.

An assertion failure with a valid final observation writes and attaches its
actual image, any expected or previous image and available differences, and a
JSON report containing measurements and findings to the Playwright result.
Each invocation has its own output location, including concurrent assertions
within one test. Errors without an observation must not fabricate screenshots;
diagnostics identify the error. Artifact failures must not replace the original
assertion or capture failure. Passing assertions do not write failure artifacts.

A clean packed consumer must run real Playwright Test cases against HTML/CSS
and Canvas using the same matcher API. Delayed successful rendering is observed
without replaying the input, permanent mismatches fail with useful attachments,
and negation, soft assertions, configured and overridden timeouts, invalid
options, capture errors, and concurrent artifact paths are verified through the
runner's actual results. Public declarations compile in that consumer without
repository source imports.

## Playwright baseline assertions

The optional `slicewright/playwright` entry point exports `toMatchUIBaseline`
and adds it to its extended `expect`. It accepts a browser target, a nonempty
snapshot name, and options with a required explicit rendering `environment`
key. The manifest path is resolved by the active test's `snapshotPath(name)`;
the runner owns project/platform separation and custom path templates.

The matcher loads and validates the existing baseline once per assertion,
then compares fresh target captures against that fixed reference. Optional
`checks` adds browser checks and pixel policies but cannot supply a different
`reference`. Positive timeouts and intervals, configured expect deadlines,
remaining test budget, negation and soft assertions follow `toMatchUI`.
The assertion deadline includes baseline loading. Actions are never repeated.

Missing, corrupt or incompatible baselines and invalid inputs are errors in
both polarities, not visual mismatches. No capture starts after a timed-out
load finishes. Failure assertion JSON identifies the baseline path and
environment when resolved; valid failed observations also retain the reference,
image differences and offline HTML report. Unavailable captures produce no
invented image. Late loads cannot add observations or attachments.

The matcher never creates or changes baseline files, including when Playwright
is run with `--update-snapshots`. Approval remains a separate explicit
`saveBrowserBaseline(..., { approved: true, environment })` operation. DOM,
Canvas and custom browser targets use the same assertion and baseline format.

## Persistent browser baselines

The browser entry point can save an explicitly approved `BrowserSnapshot` with
`saveBrowserBaseline` and load it with `loadBrowserBaseline`. Saving requires
`approved: true` and a nonempty caller-owned environment key. Loading requires
the same environment key and returns a snapshot usable by `checkSnapshot` and
the Playwright matcher. The key identifies the consumer's browser, platform,
viewport, device scale, fonts, and other rendering assumptions; the library does
not infer those assumptions or choose a baseline automatically.

A baseline has a versioned JSON manifest and a content-addressed PNG beside it.
The manifest identifies the slicewright browser-baseline format, version one,
environment, measurement, clip, raster dimensions, and the PNG's SHA-256 digest.
The PNG path is derived from the manifest filename and validated digest, never
from an arbitrary path or URL in JSON. Measurements, text, text bounds, alpha,
and raster pixels round-trip. JSON is validated with typia; unsupported formats
or versions, empty or mismatched environments, malformed measurements, missing
or invalid PNGs, digest mismatches, and inconsistent dimensions are rejected.
Loading never creates or updates a baseline.

Saving validates and serializes its inputs before any filesystem write. It
stages a complete PNG before exposing its digest filename, then commits complete
metadata through a same-directory rename. A concurrent reader sees the previous
or new complete baseline, not metadata paired with a partial image. Existing
digest files must match their contents, and previous digest images remain
available to readers. Invalid or unapproved writes and failures before metadata
replacement preserve an existing baseline. Temporary files are cleaned up.
This is not a disk-durability guarantee or a lock between competing approvals.

Neither assertions, missing references, environment variables, nor a test
runner's snapshot-update flag implicitly approve a baseline. Creation and
replacement both require an explicit approved save call. Tests cover round-trip
and replacement, rejection without writes, corrupted or incompatible files,
concurrent readers and saves, and preservation after an image-install failure.
A clean packed consumer saves a rendered baseline, loads it in another process,
and verifies both matching and changed rendered UI through the public APIs.

## Browser engine compatibility

The browser targets, snapshot checks, persisted references, and Playwright Test
matcher use the same public APIs with Playwright's Chromium, Firefox, and WebKit.
Viewport CSS-pixel geometry, content measurements, real pointer input, capture
clipping, and observation-only matcher retries retain the same contract on each
engine. References are captured and compared within the same explicit rendering
environment; pixel equality between different browsers or platforms is not
promised. Playwright WebKit coverage does not assert compatibility with a
particular released Safari or mobile browser.

Packed-consumer verification runs the same DOM and Canvas scenarios on all
three engines, including viewport and DPR variation, scroll, fixed and sticky
captures, persisted baseline round-trips, and deliberate visual, layout, text,
and hit-target failures. The real Playwright Test suite runs each matcher
scenario in three named projects, checking intended failures and attachments
separately per engine. Reports identify the browser and artifacts remain
separate so one engine cannot overwrite another's evidence.

Persisted pixels must round-trip byte-for-byte. The consumer's fresh-render
comparison may explicitly allow small RGB differences inside measured text
bounds (mean 0.01, p99 0, maximum 32 on the 0–255 error scale), while requiring
identical metadata, alpha, and pixels outside those bounds. This is a test
fixture policy, not a change to the library's zero-tolerance default. It can
admit tiny text-rendering regressions within that budget; guards must reject
larger peak or aggregate drift, changes outside text bounds, alpha changes,
and the real activated UI under the same tolerance. Other interaction and
negative-control comparisons retain their existing strict checks.

The verification commands use the browsers installed for the locked Playwright
version. A Chrome channel override applies only to Chromium. A missing browser
is an error with installation guidance, never a silently skipped engine. CI
installs the required engines and runs both packed-consumer suites.

## Browser keyboard focus

Browser measurements may include a `focus` object with boolean `focused` and
`visible` states. `domTarget` observes the root element's native `:focus` and
`:focus-visible` states; descendants do not implicitly focus their parent.
`regionTarget` accepts the same explicit instrumentation from Canvas or other
renderers. Visible focus requires focused state. Missing instrumentation is
unknown, never equivalent to false. Existing measurements without focus remain
valid, and baseline save/load preserves supplied focus metadata.

`checkSnapshot` and `toMatchUI` accept `focus: { focused, visible? }`. A missing
observation returns `browser.focus-missing`; an observed mismatch returns
`browser.focus`. Malformed or contradictory states and expectations are input
errors. Capture rejects focus changes during its observation just as it rejects
geometry or text changes. Geometry-only comparisons do not compare focus.

Focus-visible metadata describes the renderer's state, not proof that a focus
indicator was painted. Consumers pair it with pixel/reference assertions to
verify the actual indicator. Keyboard input remains the test runner's job;
assertions never press keys, move focus, or retry activation.

A clean installed-package scenario runs native Tab/Shift+Tab navigation and
Enter/Space activation on HTML controls and an instrumented Canvas UI in all
three browser engines. It checks disabled-control skipping, visible focus
pixels, and exactly one activation per key. Deliberate broken focus order,
missing focus painting, and duplicate activation must be rejected. The same
focus assertions work through the Playwright matcher.

## Browser HTML reports

`writeBrowserReportHtml(directory, output)` reads one artifact directory produced
by `writeBrowserArtifacts` and writes a new, standalone, read-only HTML file.
The `browser-report <directory> --out <file.html>` CLI prints JSON with its path
and report outcome: exit 0 for a passing report, 1 for findings, 2 for invalid
input or output. An existing output is refused, including artifact files; the
viewer never approves, replaces, or edits baselines or source artifacts.

The viewer embeds actual, available reference/previous, and corresponding
difference PNGs, with image tabs, a comparison opacity control, and optional
measurement overlays. It displays findings and their details, named content and
text bounds, clip, dimensions, and supplied focus metadata. Missing browser,
font, or platform identity is displayed as unrecorded, never inferred. Images
with different dimensions remain inspectable at their own size; overlays use
each snapshot's viewport clip, and a difference image has no measured overlay.

Input JSON is validated with typia and measurement geometry is checked. PNGs
must decode and match recorded dimensions (difference images use the maximum
pair dimensions). Only fixed artifact filenames in the supplied directory are
read; JSON paths are ignored so downloaded artifacts remain portable. Source
symlinks are refused. Untrusted text is displayed as text, never HTML or script.
The HTML uses embedded assets and no network, CDN, server, or package runtime.
Unit and clean packed-consumer checks cover relocation, corrupt input, existing
output preservation, hostile text, browser interaction, and offline viewing.

## Browser regional pixel policies

`checkSnapshot` and `toMatchUI` accept `pixelRegions` alongside a reference:
an explicit, nonempty list of uniquely named regions, each with nonempty
`bounds` rectangles and `pixels: { mean, p99, max }` tolerances on the 0–255
premultiplied difference scale. Rectangle coordinates are local to the captured
image in CSS pixels, not viewport or device pixels. Fractional rectangles
include every touched pixel by rounding outward. All bounds must be finite,
positive, and fully inside the actual image; covered pixels must not overlap,
even within one region. Names must be nonblank and unique. Tolerances must be
finite and between 0 and 255. Invalid policies, missing references, or combining
regional and whole-image `pixels` tolerances are input errors.

Each region's mean and p99 are calculated over only its covered pixels. Every
pixel outside the declared regions remains exact. Alpha must remain identical
inside and outside regions, even when an RGB tolerance is nonzero. Transparent
RGB retains the existing premultiplied comparison semantics. A reference size
mismatch is still an error finding; no policy can excuse it. `changedFrom`
continues to check the complete image independently of regional allowances.
No content, text, or ignored area is inferred and no baseline is updated.

A regional mismatch produces `browser.pixel-region`, an outside mismatch
`browser.pixels-outside`. The report retains whole-image statistics plus
`pixelPolicy` with the declared names, bounds, applied tolerances, rounded
pixel bounds, sample counts, regional statistics, and alpha-change counts,
including the strict outside result. JSON artifacts and the HTML viewer expose
this policy and its results. Snapshot metadata, text, and geometry assertions
are separate; a tolerance may intentionally admit small real visual changes
inside its declared budget.

Unit tests cover exact defaults, per-region mean/p99/peak limits, alpha and
outside guards, fractional rounding, malformed/overlapping bounds, dimension
mismatches, and changes inside allowances. A clean installed-package scenario
uses the same policy API for real DOM and Canvas captures in all three engines,
accepts a declared small color change, rejects border and larger region changes,
and exercises the Playwright matcher without weakening unrelated comparisons.

## Browser failure context

DOM and region captures include optional `rendering` metadata: the observed
viewport in CSS pixels, device scale factor, runner platform, and the connected
browser's name and version when available. Source `environmentLabels` are
caller-supplied string labels (for example font-set or environment keys), copied
into the capture and clearly identified as supplied labels. The runner platform
is not claimed to be the remote browser's operating system. Capture rejects a
DPR change during the screenshot. Old or custom snapshots without rendering
metadata remain valid; missing identity stays unknown, never guessed.

Rendering metadata is validated, copied into JSON/HTML artifacts, and preserved
by baseline save/load. It is diagnostic context, not an automatically approved
baseline environment key and not an additional pixel/geometry assertion.
Malformed dimensions, DPR, browser identity, or labels are input errors.

Each failed Playwright UI assertion with a valid captured snapshot automatically
attaches a standalone HTML report alongside its existing JSON and PNG files.
The report distinguishes the failed assertion (including negation and capture
errors after a last valid observation) from the positive snapshot-check result:
a matching positive observation must not make a failed negated assertion look
successful. The HTML CLI result also reflects a recorded assertion failure.
When no valid observation exists, only assertion diagnostics are attached; no
pixels, environment, or HTML observation is fabricated. Passing assertions
produce no failure attachments. Unique filenames preserve concurrent/soft
failures. HTML generation errors retain the original assertion/capture failure
and already attached diagnostics, using the existing artifact-error reporting.

Unit and clean installed-package browser tests verify optional metadata,
validation, baseline/artifact round-trips, literal hostile labels, and the HTML
failure status. The real Playwright suite verifies one HTML per valid failed
observation across Chromium, Firefox, and WebKit, including negation and
concurrent failures, while unavailable captures retain diagnostics only.

## Browser sustained stability

The optional Playwright entry point exports `toBeStableUI` and adds it to its
extended `expect`. It observes a browser target until at least two valid
snapshots span a finite positive `duration` (default 200 ms) without a change.
The existing Playwright timeout and interval options, assertion/test deadlines,
soft assertions, and isolated failure artifacts apply. Polling only captures;
it never retries input actions. This is sampled stability, not a claim that
every intervening animation frame was identical.

Each observation is compared with the first snapshot of the current stable
window, so cumulative drift cannot hide behind small adjacent differences.
Pixels are exact unless explicit nonnegative finite mean/p99/max tolerances
are supplied. Absolute clip and measurement geometry, named content and text,
focus metadata, and recorded viewport/DPR must remain equal. Browser identity
and caller labels are diagnostic context, not visual stability criteria.
Object prototypes are not visual state: supported measurement records compare
by their cloned values. Snapshots without rendering metadata remain supported.
A changed observation starts a new window for the positive matcher. The anchor is an independent copy,
so a custom capture callback reusing buffers cannot mutate prior observations.

A negated assertion waits for an actual observed change; an initial snapshot
or an incomplete stable window cannot satisfy either polarity. Stable samples
continue polling for a change under negation until the native deadline. Invalid
options/snapshots and capture exceptions propagate immediately for both
polarities. Failures retain the last valid snapshot, its compared window anchor,
findings, assertion polarity, and HTML/JSON/PNG diagnostics. An incomplete window
is reported explicitly rather than described as an observed change.

Deterministic tests cover duration boundaries, window resets, cumulative drift,
mutable buffers, geometry/text/focus changes, missing metadata, and validation.
A clean installed Playwright consumer checks settled DOM and Canvas output,
observed change, pending-window negation, deadlines, capture errors and failure
artifacts in Chromium, Firefox, and WebKit using the same public API.
