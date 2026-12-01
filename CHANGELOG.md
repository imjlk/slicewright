# Changelog

## 0.11.2 — 2026-12-02

### Patch changes

- [26e47b0](https://github.com/imjlk/slicewright/commit/26e47b0a034ac4b4b94ecdaa7bfa0993e6a671f8) Report the smallest renderable display size in inspections and builds, and explain how sprite target sizes relate to the prepared canvas. Keep existing TypeScript preview sheet objects compatible and report each omitted cell once. Quote frame names in atlas errors and list missing-frame suggestions in linear time. Include the build manifest example in agent-mode help. — Thanks @imjlk!

## 0.11.1 — 2026-12-01

### Patch changes

- [f25c0a6](https://github.com/imjlk/slicewright/commit/f25c0a6b848551474d9d7bf72b886128e38c1be2) Make preview `--cells diagnostics` write the sheet when no finding marks a place, leaving the cell out and reporting why. Suggest the closest `--cells` name for a typo, and document that `target` needs `--target-size`. List available frame names when a preview or atlas frame is missing. Include `minSize` on inspect `size.target-mismatch` findings. Tell `kind: "sprite"` `targetSizes` mismatches that the sprite keeps its prepared size unless the piece sets width, height, or scale. Add `--help` examples for `inspect --target-size` and a build manifest with `targetSizes`, `kind: "sprite"`, and a schema pointer. Document that preview reports a target-size mismatch in JSON and exits 0, so `inspect` is the command that gates a size check. — Thanks @imjlk!

## 0.11.0 — 2026-12-01

### Minor changes

- [b6167b1](https://github.com/imjlk/slicewright/commit/b6167b1e0d69aabbc0adaa10b555748b51bdba4f) Preview a named Phaser atlas frame with `preview buttons.json --frame btn-hover --out hover.png`. The sheet uses the frame's packed pixels and slice geometry, so `--cells diagnostics` shows the affected rows and columns directly on the selected frame. — Thanks @imjlk!
- [0e7e9b0](https://github.com/imjlk/slicewright/commit/0e7e9b070e45993b9083121750008296782a7c3d) Use `kind: "sprite"` in a build manifest to pack plain images alongside sliced UI. A speech-bubble body can stretch while its tail keeps its original pixels in the same Phaser atlas. — Thanks @imjlk!
- [510d724](https://github.com/imjlk/slicewright/commit/510d724355725efff8fc646bafb9e7199cd2f125) Check a display size with `inspect --target-size` and render it as a `target` preview cell.
  Detect and highlight partly transparent inner bands around opaque panel centers.
  Guide `pack --out` users to a PNG path when they supply a JSON filename. — Thanks @imjlk!
- [6b83b05](https://github.com/imjlk/slicewright/commit/6b83b05a38facabca789104a384bffb917d696e3) Set `targetSizes` on a build piece to check the display sizes your UI requires. A mismatch fails the build before packing and reports the asset name, requested size, rendered size and minimum display size. — Thanks @imjlk!

## 0.10.0 — 2026-11-29

### Minor changes

- [cdaa03a](https://github.com/imjlk/slicewright/commit/cdaa03a2eeb44111b5c9767deeee4bbde5268dbb) `inspect --watch` and `preview --watch` rerun when the JSON file passed to `--layout` changes. Saving new slice boundaries updates the inspection report or preview sheet, even if the PNG stays the same. — Thanks @imjlk!

### Patch changes

- [06c8ae9](https://github.com/imjlk/slicewright/commit/06c8ae91bef1b23646959eee3b68ac37744819b1) Clarify shell completion in CLI help, the command reference, and the art skill. Report commands print JSON, and `complete` prints a shell script. The JSON command catalog includes `complete`. — Thanks @imjlk!
- [51312ef](https://github.com/imjlk/slicewright/commit/51312efd926f311530e562c9207a8da782eeb817) Preserve transparent colors in 8-bit and 16-bit RGB and grayscale PNGs, including one-pixel RGB images. Truecolor PNGs with a suggested palette now use their original color and alpha values when inspected, normalized, or packed. — Thanks @imjlk!
- [0b8f1c0](https://github.com/imjlk/slicewright/commit/0b8f1c0216f267a203345428edca159ddcd1c7cb) Update typia to 15.5.0 and build with ttsc 0.38.1 and Go 1.27.4. The browser development tests use Playwright 1.65.1, and the optional public peers continue to accept Playwright 1.64. Packed-package checks run in plain Node and give Firefox a temporary app-data directory on macOS. — Thanks @imjlk!

## 0.9.0 — 2026-11-26

### Minor changes

- [b1d94ab](https://github.com/imjlk/slicewright/commit/b1d94aba704122da959d30f03903f223354e56d4) Upgrade gunshi and `@gunshi/plugin-completion` to 1.0.0-rc.13. Human `--help` now shows option values as `<name>` (`--out <out>`), names the options a command requires in its usage line and in the program's command list (`normalize --out <out> <input>`), and ends with a single `slicewright <COMMAND> --help` pointer. An extra argument a command does not take is now a usage error (`inspect a.png b.png` says `Unexpected argument "b.png" for inspect` and exits 2) rather than running with only the words it takes. Parsing of the arguments a command does take, other error messages, exit codes, agent mode, the `commands` JSON catalog, and shell completion are unchanged. — Thanks @imjlk!

## 0.8.0 — 2026-11-04

### Minor changes

- [5d9dc6d](https://github.com/imjlk/slicewright/commit/5d9dc6d08fc2d3ea6f9950aac4e4b7d141239cf5) The package root no longer re-exports every module. It exports the art pipeline (PNG, chroma, resize, inspect, layout, prompt, normalize, preview, compare, pack, build, Phaser and Aseprite sheets, and target export) and not the CLI argument helpers. `slicewright/browser` and `slicewright/playwright` are unchanged. — Thanks @imjlk!

### Patch changes

- [acd07a9](https://github.com/imjlk/slicewright/commit/acd07a90e1ace5044f279619ca1d8fad773b3817) A multi-region finding that names `--mode three` or `--mode three-vertical` now includes `normalize` with inspect, preview, and export. Normalizing the replacement body without that flag detects a nine-slice again. — Thanks @imjlk!
- [8ac0a6b](https://github.com/imjlk/slicewright/commit/8ac0a6b14196c4cec0fde51fe78b6cd1327bd511) A multi-region finding, and the export error that repeats it, now names `--mode three` or `--mode three-vertical` when the replacement body does not resize on both axes. Later inspect, preview, and export need that flag, or they detect a nine-slice again. The `prompt --from` correction still does not mention a CLI flag. — Thanks @imjlk!

## 0.7.3 — 2026-11-04

### Patch changes

- [c00bca7](https://github.com/imjlk/slicewright/commit/c00bca7a2d929b3b46a174a00562d19ed8637606) `prompt --from` now adds a correction for a `regions.multi` finding, even though that finding is informational: keep the crest or tail out of the next image and draw it afterwards as its own sprite. Other info findings, and export codes such as `target.unsupported`, still add none. — Thanks @imjlk!
- [5454709](https://github.com/imjlk/slicewright/commit/54547098a76dcc1fee181a83a8b064f8c6400599) `prompt --from` names one body for a `regions.multi` finding when the report records how many stretch regions each axis kept: a nine-slice, a three-slice, or a vertical three-slice. A report without those counts still lists all three. — Thanks @imjlk!
- [8b6f9be](https://github.com/imjlk/slicewright/commit/8b6f9beb0bec26d1134e13ba1b9de45f7dc58b89) A multi-region layout's `regions.multi` finding, and the `target.unsupported` error on export, now say to draw the fixed detail, such as a crest or a tail, as its own sprite. The body is a nine-slice when both axes still resize, a three-slice when only the width does, and a vertical three-slice when only the height does. No target can export more than one stretch region per axis. — Thanks @imjlk!

## 0.7.2 — 2026-11-01

### Patch changes

- [f6615a8](https://github.com/imjlk/slicewright/commit/f6615a83a4841da64e0ed08ad9e5f1ae14e0eafa) `build` reports keep each Unity and Defold export's `usage` text again. A command's `--help` now shows `[options]` in its usage line, marks required options with `(required)`, and ends with its exit codes, as the agent-mode help does. An unknown option before or after a command name (`slicewright --bogus inspect x.png`) prints only the unknown-option message, without a spurious unknown command or missing argument. A layout, report, atlas, or build manifest that is not valid JSON is named with the parser's reason (`--layout x.json is not valid JSON (...)`). `normalize --pixel-art` no longer suggests `--pixel-art` in its snapped note, and `prompt` names only the missing `--kind` or `--style`. `complete` is listed in `slicewright commands` and the agent-mode help. The build skill reference now says that only error-level findings fail a build; inset and padding differences are warnings. — Thanks @imjlk!

## 0.7.1 — 2026-11-01

### Patch changes

- [120e34c](https://github.com/imjlk/slicewright/commit/120e34cac7a714f104f4af3c267fb5e222a3b1e8) Upgrade `gunshi` and `@gunshi/plugin-completion` to `1.0.0-rc.1`. The program's `--help` now shows each command's arguments (for example `inspect <input>`), and options given before the command name (`--tolerance 3 inspect x.png`) are parsed instead of rejected. Shell completion also offers `--help`, `--version`, and `--no-<flag>`. A flag with no value and a value given to a negated flag get readable messages. — Thanks @imjlk!

## 0.7.0 — 2026-11-01

### Minor changes

- [2924500](https://github.com/imjlk/slicewright/commit/29245009900cdb808265936db08761542d570861) Developer experience follow-ups to 0.6.0:
  
  - A missing input file is reported as `<path> does not exist.` instead of a system error, for every command; a build names the piece (`pieces[0].input`), `--layout` names the flag, and an atlas whose image is missing names its `meta.image`.
  - A layout file that is not a layout now says what it should hold and lists its first problems in words, instead of typia's text and the outdated `--insets` advice.
  - `--pixel-scale` that fits the art's edges poorly (below 0.85) adds a `pixel.scale-mismatch` warning suggesting the whole scales that fit.
  - `--target` typos (on the command line and in a manifest) suggest the closest target; `key` threshold errors name the flags as you typed them; `prompt` mentions `--from` only when you used it; the missing diagnostics cell error reads plainly.
  - Preview, frame, export, and normalize reports include `insetsSource`.
  - Help: examples for the program and `targets`, no `[slicewright] <OPTIONS>` row, a real description for `--no-crop`, and each command's own options before `--help` and `--version`.
  - The README quickstart now creates the button it packs, and the skill notes that `pack` takes the atlas JSON from `normalize --target phaser` or `--atlas`.
  
  Compatibility: `slicewright targets` now prints `{"targets": [...]}` instead of a bare array; read `.targets`. Paths in `build` reports (and `build --watch`) are now relative to the manifest's directory, as the manifest gives them, instead of absolute; a path on another drive stays absolute. — Thanks @imjlk!
- [ba49012](https://github.com/imjlk/slicewright/commit/ba490123c687e6cba8e4efe6d3c996f504d8850c) The browser regression guidance is now its own agent skill, `slicewright-browser`, scoped to `slicewright/browser` and `slicewright/playwright`. The `slicewright` skill's description now covers only nine-slice and three-slice game UI art, so general browser or Playwright tasks no longer trigger it. `npx skills add imjlk/slicewright` offers both (`--skill` picks one), the Claude Code marketplace lists each as its own plugin, and both skills declare `compatibility` as a top-level field. Manual installs that linked `skills/slicewright` for browser checks should also link `skills/slicewright-browser`. — Thanks @imjlk!
- [5c0b498](https://github.com/imjlk/slicewright/commit/5c0b498def099c5c835c9897110a64ead2b3ade2) Agent mode: when gunshi's `getAgentProfile()` detects an AI coding agent (or `AI_AGENT=<name>` is set), `--help` is concise and plain. It gives one line per command, or per argument and option with its type, choices, default and `--[no-]` form, then the examples, with no ANSI codes in help or error messages. `SLICEWRIGHT_AGENT=1` forces agent mode and `SLICEWRIGHT_AGENT=0` turns it off. Command output and exit codes are unchanged. — Thanks @imjlk!
- [a16941c](https://github.com/imjlk/slicewright/commit/a16941c02fbe688ffbed4c9c0044896664c0ddd0) New `slicewright commands [name]` prints every command as JSON: its usage line, arguments, options (type, required, default, choices, description, negatable, short form, second names), the exit codes it can end with, and its examples. It reads the same definitions the parser runs, so agents can trust it over docs for the installed version. — Thanks @imjlk!
- [b0f8bdf](https://github.com/imjlk/slicewright/commit/b0f8bdfd58d9fd2e9195a922e6c2b39a0dde7b08) Shell completion: `slicewright complete <bash|zsh|fish|powershell>` prints a completion script (through `@gunshi/plugin-completion`). Commands, options, enum choices, `--target` names, `commands <name>`, and image, JSON, or directory paths complete with Tab. A missing or unknown shell is a usage error (exit 2). Every other command still prints JSON only, and `complete` stays out of the command catalog and agent-mode help. — Thanks @imjlk!

### Patch changes

- [23427ef](https://github.com/imjlk/slicewright/commit/23427ef51d552fe6d04bb064e16c0d23bf558e1e) `docs/commands.md` lists every command's `--help`, generated from the command definitions by gunshi's `generate()` (`pnpm docs:commands`), and a test keeps it current. Parse errors that gunshi 1.0 introduces (a flag given without its value, or a value given to `--no-<flag>`) get the same plain usage messages as the rest. — Thanks @imjlk!

## 0.6.0 — 2026-11-01

### Fixed

- [42840d6](https://github.com/imjlk/slicewright/commit/42840d6a522391cae47df086ca2a798b73f4f024) Create missing output folders for every command that writes a file, always report the normalized `layout` so any normalize report works with `--layout`, report `insetsSource: "layout"` for a given layout, refuse cross-drive image references on Windows with a request for `--image-ref`, warn with `target.image-ref` when a Godot texture path leaves the project, name the missing `@playwright/test` peer and the artifact folder `browser-report` expects, and add examples and clearer option text to `--help`. — Thanks @imjlk!

### Added

- [7750a97](https://github.com/imjlk/slicewright/commit/7750a976feec92c7914889e469776a18dbf30ba9) Tell flat pixel art apart from art that is not pixel art: with too few color edges on both axes, `--pixel-art` now reports `pixel.grid-undetermined` with the candidate scale (the largest every edge lies on, and its divisors) instead of `pixel.no-grid`, a sparse axis takes the scale found on the other axis, and the new `--pixel-scale N` option snaps art at a known scale. — Thanks @imjlk!
- [253e290](https://github.com/imjlk/slicewright/commit/253e2907378cda627c9162b97658aee92090b6b5) Clearer flag names alongside the existing ones: `key --keep-below` and `--drop-above` for `--keep` and `--drop`, and `compare --as` for `--kind`. The old names keep working; giving both names of one flag is a usage error. — Thanks @imjlk!
- [5060d48](https://github.com/imjlk/slicewright/commit/5060d48beb3c34408176ddce9157c9e02195520a) Readable errors: CLI usage errors name the missing flag, list an option's choices, and suggest the closest flag or command, and a refused build manifest lists every problem with its path and the closest allowed key. Manifests may carry a `$schema` key, and the package publishes a JSON Schema for them at `schema/build-manifest.schema.json`. — Thanks @imjlk!

### Changed

- [3d5f5d0](https://github.com/imjlk/slicewright/commit/3d5f5d09918af9f47fb85e832829b6b01ae4ed3f) Support Node 22: `engines` now allows Node 22 or newer and the published types are checked against Node 22, and the skill no longer asks users on Node 22 to upgrade. — Thanks @imjlk!

## 0.5.0 — 2026-10-31

### Minor changes

- [9cbcd26](https://github.com/imjlk/slicewright/commit/9cbcd26d6b4c4a7805c181d80664163563138b63) Add `toMatchUIBaseline()` for read-only Playwright assertions against explicitly approved DOM and Canvas baselines, using runner snapshot paths, environment validation, bounded loading and automatic failure reports. — Thanks Neo!

### Patch changes

- [d7fd21d](https://github.com/imjlk/slicewright/commit/d7fd21dbc01028a67d513ba3ed78bcbebeb195be) Guide agents through renderer-neutral browser regression checks with explicit content regions, reviewed baseline approval, matching rendering environments, responsive multilingual coverage and failure-report inspection. — Thanks Neo!

## 0.4.0 — 2026-10-30

### Minor changes

- [dee2996](https://github.com/imjlk/slicewright/commit/dee2996a6b96e78b74c069cdc15b1949f84a3967) Add `expect(target).toBeStableUI()` to wait for sampled visual stability across HTML/CSS, Canvas, and custom browser targets, with duration windows, explicit pixel tolerances, native Playwright deadlines, and failure diagnostics. — Thanks Neo!
- [de5f109](https://github.com/imjlk/slicewright/commit/de5f1096553e793b780066bc50e10e232c479f72) Add an offline, read-only HTML viewer for browser failure artifacts with image comparisons, measured-region overlays, and a browser-report CLI. — Thanks Neo!
- [23be3e1](https://github.com/imjlk/slicewright/commit/23be3e1614fdb3faec84a3d811faf97a004dd5f8) Add explicit browser baseline save and load APIs with versioned metadata, rendering-environment checks, PNG integrity validation, and complete-snapshot replacement for later UI regression tests. — Thanks Neo!
- [d248918](https://github.com/imjlk/slicewright/commit/d248918ac4e83be49053173dddcc7678af08a028) Add optional Playwright Test assertions that wait for DOM and Canvas UI expectations and automatically attach failure images and reports without repeating user input. — Thanks Neo!
- [8df1c04](https://github.com/imjlk/slicewright/commit/8df1c04081c11b75c773b6c82383a541b208f5d2) Add explicit named-region pixel tolerances for DOM and Canvas browser assertions, retaining exact alpha and outside-region checks with per-region diagnostics. — Thanks Neo!
- [d447543](https://github.com/imjlk/slicewright/commit/d447543130480fa7cdb44a7ceb09c8537501ab1e) Observe and assert keyboard focus through the same DOM and Canvas browser API, including focus-visible state and missing-instrumentation diagnostics. — Thanks Neo!
- [072e5bf](https://github.com/imjlk/slicewright/commit/072e5bfd4d9178f44a6871a9c1f8c4c40053fbf4) Add the optional `slicewright/browser` API for verifying HTML/CSS and Canvas UI with the same Playwright-driven interactions, explicit content regions, rendered pixel comparisons, and diagnostic artifacts. — Thanks Neo!
- [7e19dc9](https://github.com/imjlk/slicewright/commit/7e19dc94fcb173f902d0f03a87abf23c0a427d57) Automatically attach offline HTML reports to failed Playwright UI assertions, distinguish negated assertion failures from positive observations, and preserve observed rendering context and supplied environment labels in snapshots, reports, and baselines. — Thanks Neo!

### Fixed

- [654bfe6](https://github.com/imjlk/slicewright/commit/654bfe60c3dd544b9e649ade10d0911f2b160383) Compare custom target measurement records by value so null-prototype records cannot be mistaken for a visual change on the first stability capture. — Thanks Neo!
- [6ae58db](https://github.com/imjlk/slicewright/commit/6ae58db2289d0d7885e730a825f6b28a7416d4ee) Recover missed watch notifications with a lightweight file-metadata fallback, including immediate saves after startup and file replacements that preserve modification times. Stop polling and pending rebuilds when the watch is aborted. — Thanks Neo!

### Patch changes

- [2e41ddd](https://github.com/imjlk/slicewright/commit/2e41ddd1481c17ba48320116695e9b67d5256999) Add a reusable layered UI assembly recipe to the skill, with explicit attachment placement, total content insets, responsive rules, and checks for enlarged multilingual text and decoration input handling. — Thanks Neo!

## 0.3.2 — 2026-10-27

### Patch changes

- [3c6483c](https://github.com/imjlk/slicewright/commit/3c6483cef5a28b14b82b5bbbe7d6e0d0d14cdfb8) Clarify that `--layout` accepts a SliceLayout or a report containing a `layout` field. When a single-region normalize report is passed instead, explain how to reuse its insets, applicable slice mode and tiling options, and optional content padding. — Thanks Neo!
- [b8ca761](https://github.com/imjlk/slicewright/commit/b8ca7619705606084e93266c791b7e4e34dc8d93) Clarify the agent skill's state-family validation: preserve matching source proportions, keep normalized canvases intact, verify shared insets in the final atlas, and use one runtime content box across states. Document consistent matching settings and review of detection warnings after shared insets are applied.
  
  Show how to swap Phaser NineSlice state frames while refreshing their rendered texture coordinates and preserving the button's draw size. — Thanks Neo!

## 0.3.1 — 2026-10-27

### Patch changes

- [d813268](https://github.com/imjlk/slicewright/commit/d813268930d6655185c12097a321077e74b66e98) Guide agents through layered UI made from a stretchable body, fixed ornaments, and runtime content, with explicit attachment coordinates and checked text regions for CSS and Phaser. — Thanks Neo!
- [db3c23a](https://github.com/imjlk/slicewright/commit/db3c23a23597f265a6067ef81d3b3480b155506d) Guide agents to validate real text and controls at intended sizes, with a runnable layered CSS panel example and browser checks for clipping and overlap. — Thanks Neo!
- [4dd6ac3](https://github.com/imjlk/slicewright/commit/4dd6ac37a3b45d5f9b2a32b46a29bedf0ef519a4) The agent skill guides matching UI sets from a shared art brief and accepted reference through separate asset generation, final-scale comparison, and state-family validation with shared insets. It distinguishes visual style review from outline checks and provides command examples that save reports for later checks. — Thanks Neo!

### Changed

- [a745106](https://github.com/imjlk/slicewright/commit/a745106e1b005ecab7647f8ec86b231466e1fa4b) The agent skill documents 0.3 features: build manifests with state groups and `sharedInsets` (new `references/build.md`), `prompt --from` and `--piece`, the preview diagnostics cell, `padding.clamped` and the build group findings, repeating `--mode three` on preview and inspect, and the Node.js 24 requirement. — Thanks @imjlk!

### Fixed

- [9ca7f74](https://github.com/imjlk/slicewright/commit/9ca7f74000d3d518b2a63afd56de39cc38b488a6) `--pixel-art` finds whole-number upscales exactly (a 6x upscale no longer reads as about 6.3x); a multi-region `normalize --keep` report includes its `layout`, which `inspect`, `preview`, `frame`, and `export` read back with `--layout`; an Aseprite sheet lists each slice skipped for having no center as `aseprite.no-center`; `prompt` explains a missing `--kind` or `--style` with `--from`; and the compare corrections no longer call set pieces "states". — Thanks @imjlk!

## 0.3.0 — 2026-10-26

### Added

- [6b29f13](https://github.com/imjlk/slicewright/commit/6b29f13eccc503ea00de599e73e07fc0dd813231) `preview` adds a diagnostics cell that marks where findings are: the first differing stretch lines in red, tiled-span seam ends in red, and partly transparent interior pixels in yellow. `alpha.interior` now reports the interior `region` it checked. — Thanks @imjlk!
- [18f7d77](https://github.com/imjlk/slicewright/commit/18f7d77e4ddde7b61120c8170521a3b2aa8f0cb7) `prompt --from <report.json>` appends a correction line for each warning or error in an earlier inspect, normalize, compare, or build report, and lists them as `corrections`. — Thanks @imjlk!
- [2c0f658](https://github.com/imjlk/slicewright/commit/2c0f658b646ba957060cf145d78f40ddc9ac6b4f) `--pixel-art` for inspect and normalize finds the grid of upscaled pixel art (scale, offset, native size), warns about off-grid pixels, and lets normalize snap the art to one pixel per cell before a nearest resize. — Thanks @imjlk!
- [7759bda](https://github.com/imjlk/slicewright/commit/7759bdad83bfc8f474b9207ec79ecb47dcd3e902) `normalize --keep` (and build `keep`) now rebuilds multi-region layouts: every stretch segment keeps its first lines, the fixed detail between spans stays, and the report carries the rebuilt layout. — Thanks @imjlk!
- [1d9670b](https://github.com/imjlk/slicewright/commit/1d9670be77a99b7a8be157570e910b3772150101) Build manifests take `groups` of piece states: after normalizing, each group is compared as states, a mismatch fails the build without packing, and `sharedInsets: true` normalizes the states again with their shared insets. The build report lists the groups. — Thanks @imjlk!
- [30576eb](https://github.com/imjlk/slicewright/commit/30576ebbcd1f29bee12d4bd108d1dcfea08de975) `inspect --watch` and `preview --watch` run again whenever the image changes, printing one JSON line per run, with the same watching rules and exit status as `build --watch`. — Thanks @imjlk!

### Fixed

- [65c88ff](https://github.com/imjlk/slicewright/commit/65c88ff15e3c8c09ab169830ef44ad7575c25f2e) Aseprite slice checks now reject a `sourceSize` that is not a positive whole-pixel size, and a slice with two keys at one frame (`aseprite.key-duplicate`). `build` refuses, before writing anything, an output under an existing file, a piece written through a dangling symlink onto another output, and a hard link to an input. `build --watch` watches where a dangling input symlink will point, and re-arms itself when a watched directory is replaced as a whole. — Thanks @imjlk!

## 0.2.1 — 2026-10-19

### Fixed

- [f473e80](https://github.com/imjlk/slicewright/commit/f473e800bdcf470df0213c5e6d8186579257a8c8) `build` now checks every file a piece's export targets write, such as a Godot `.tres`, for path collisions before writing anything. Targets declare their output files for this check. — Thanks @imjlk!

## 0.2.0 — 2026-10-18

### Added

- [785d762](https://github.com/imjlk/slicewright/commit/785d76266cac106fae0fb2caa365caf94a68ad44) `slicewright atlas` recognizes an Aseprite sheet (`--sheet --data --list-slices`) and checks each slice's 9-slice `center` against the pixels of every frame its keys cover, mapping bounds through trimmed frames and reporting the insets and pivot. `--slice` picks one slice. The check is also exported as `inspectAsepriteSlices` and `isAsepriteSheet`. — Thanks @imjlk!
- [bde5363](https://github.com/imjlk/slicewright/commit/bde53635113f2f3713a2ed6af95e6f21998bcc0b) Experimental `unity`, `defold`, and `godot` export targets. `unity` prints the sprite border in `TextureImporter.spriteBorder` order (`x = left, y = bottom, z = right, w = top`) and writes no file, never touching `.meta` files. `defold` prints `slice9` (left, top, right, bottom) for sprites and GUI box nodes. `godot` writes a Godot 4 `StyleBoxTexture` `.tres` with texture and content margins and per-axis stretch modes, and prints the matching `NinePatchRect` properties. All three are marked `experimental` in `slicewright targets`, and every export carries a `target.experimental` finding. — Thanks @imjlk!
- [03f385f](https://github.com/imjlk/slicewright/commit/03f385f5da57dff549af2850bf4196033ff6e96a) `slicewright compare` checks several PNGs against each other. States of one element must share a size and slice mode, detected insets and content padding must agree within `--slack` pixels, and the largest insets on each side (`sharedInsets`) must fit every state. With `--kind set`, the pieces of a matching set are compared only by outline weight. The comparison is also exported as `compareSet`. — Thanks @imjlk!
- [0592c38](https://github.com/imjlk/slicewright/commit/0592c381568eb4355908137dfa517802bdee2978) `slicewright build <manifest.json>` normalizes every piece a manifest lists, writes each with its one-frame atlas and any exports, and packs them into one atlas, so a whole set rebuilds with one command. The manifest is validated with typia (unknown keys refused) before anything is written, a build never writes over its own inputs, and nothing is packed when a piece fails. `--watch` rebuilds when the manifest or a piece's PNG changes, using `fs.watch` with no new dependencies. Also exported as `readBuildManifest`, `loadBuildManifest`, `runBuild`, and `buildInputs`. — Thanks @imjlk!

### Changed

- [5371afd](https://github.com/imjlk/slicewright/commit/5371afd425253cfa5d9aeda98557f7d997650608) The agent skill keeps its workflow in `SKILL.md` and moves the findings table, Phaser 4 usage, progress bars, and speech bubbles into `skills/slicewright/references/`. It now states one way to run the CLI (`npx -y slicewright`, which prefers the project's installed copy), drops the undefined `$SLICEWRIGHT_ROOT`, and declares `license` and `compatibility`. The repository is also a Claude Code plugin marketplace, and the README covers `npx skills add`, the plugin, and manual installs. — Thanks @imjlk!

## 0.1.0 — 2026-10-12

First release.

- Prompt plans for buttons, panels, dialogs, bars and bar fills, tooltips,
  speech-bubble bodies and their separate tails, and frames.
- Chroma-key removal with despill, premultiplied area and nearest resizing,
  `resize --match-outline` to scale a separate piece (a bubble tail) so its
  outline matches another image's, and `normalize` (crop, resize, inset
  detection, optional minimal rebuild).
- Inset detection for nine-slice, three-slice, vertical three-slice,
  repeating (tiled) edges, and multiple stretch regions, with findings for
  smearing, seams, noise, interior alpha, chroma spill, margins, thin lines lost
  to downscaling, and content padding.
- Preview sheets with cell selection, zoom, and wrapped rows.
- Phaser 4 (`scale9Borders` atlases) and CSS `border-image` targets, both
  checked in the real engines; atlas checking and packing (atlases and plain
  PNGs into one atlas and stylesheet).
- An agent skill (`skills/slicewright`).
