# slicewright

Prompt, inspect, and preview stretchable game UI art.

Nine-slice (and three-slice) art keeps its corners fixed and stretches its
edges and center. Image models do not hit exact pixel sizes, so slicewright
splits the job: the prompt asks for art that survives stretching, and
inspection finds or checks the exact slice insets afterwards.

- `prompt` turns a UI kind and a style into a structural generation prompt.
- `key` removes a green or magenta background and despills the edge. Pixels
  whose key dominance is at or below `--keep` (also `--keep-below`) stay
  opaque and those at or above `--drop` (also `--drop-above`) are cleared.
- `resize` resizes with premultiplied area averaging, or nearest for pixel art.
- `normalize` crops, resizes to the in-game size, picks insets there, can
  rebuild a smaller texture, and writes a one-frame atlas.
- `inspect` detects the stretch spans, or checks insets you give, and reports
  smearing, repeating edges, seams, noise, alpha holes, margins, and spill. It
  also finds the content padding: where text fits inside the frame. Use
  `--target-size 160x48` to check the requested and rendered sizes; a mismatch
  is a `size.target-mismatch` error (exit 1).
- `compare` checks that states of one element (normal, hover, pressed) share a
  size, slice mode, insets, and content padding, or with `--kind set` (also
  `--as set`) that the
  pieces of a matching set share an outline weight.
- `preview` renders the art at several stretched sizes on one PNG; pick
  cells with `--cells` and enlarge small art with `--zoom`. Use
  `--target-size 160x48 --cells target,source` to compare a display size with the source.
  A target-size mismatch is reported in the JSON and the sheet is still written
  (exit 0); use `inspect` when a mismatch should fail the run. To see where a
  packed button stretches unevenly, run
  `slicewright preview buttons.json --frame btn-hover --cells diagnostics --out hover.png`.
  If no finding marks a place, the diagnostics cell is left out and the rest of
  the sheet is still written.
- `export` writes engine files for Phaser and CSS `border-image`, and
  experimental values for Unity, Defold, and Godot 4; `targets` lists what each
  can represent and whether it is verified.
- `frame` writes a one-frame Phaser JSON Hash atlas with `scale9Borders`.
- `atlas` checks every nine-slice frame of a Phaser JSON Hash or JSON Array
  atlas against its pixels; given an Aseprite sheet exported with
  `--list-slices`, it checks each slice's 9-slice center instead.
- `pack` packs several atlases, such as a matching dialog, button, and bar,
  into one image and atlas, with an optional combined stylesheet.
- `build` runs normalize, export, and pack for every piece a JSON manifest
  lists, and with `--watch` builds again when the manifest or a piece changes.

slicewright does not generate images. Pair it with any image generator; the
agent skill in [`skills/slicewright`](skills/slicewright/SKILL.md) describes
the full loop.

## Use

Node 22 or newer.

```bash
npx -y slicewright prompt --kind panel --style "hand-painted fantasy wood"
npx -y slicewright key generated.png --out keyed.png
npx -y slicewright normalize keyed.png --width 480 --out ui/panel.png --name panel --target phaser,css
npx -y slicewright preview ui/panel.png --out panel-sheet.png
npx -y slicewright atlas ui/panel.json
npx -y slicewright key generated-button.png --out keyed-button.png
npx -y slicewright normalize keyed-button.png --width 240 --out ui/button.png --name button --target phaser
npx -y slicewright pack ui/panel.json ui/button.json --out ui/ui.png --css
```

`pack` takes the atlas JSON that `normalize --target phaser` (or `--atlas`)
writes beside each piece. Run `npx -y slicewright --help` for every command, and `--help` after a
command for its options and examples. Output folders are created as needed. Install it in a project with
`npm install --save-dev slicewright` to pin the version; the art pipeline is
importable as a library (`import { inspectRaster, exportForTarget } from 'slicewright'`).
The root entry is that pipeline only: PNG, chroma, resize, inspect, layout,
prompt, normalize, preview, compare, pack, build, atlases, and target export.
CLI argument helpers are not exported. Browser and Playwright APIs stay at
`slicewright/browser` and `slicewright/playwright`.

From a clone, follow [Development](#development), then `node dist/cli.js`.

Under an AI coding agent (Claude Code, Codex, Cursor, Gemini CLI, and others
that gunshi's `getAgentProfile()` detects), `--help` is concise: one line per
command or option with its type, choices, and default, then the examples, and
no ANSI codes. Set `AI_AGENT=<name>` to turn this on for an agent that is not
detected, `SLICEWRIGHT_AGENT=1` to force it, or `SLICEWRIGHT_AGENT=0` for the
full help. Command output and exit codes are the same either way.

Commands print JSON on stdout, except `complete`, which prints a shell script.
Exit codes are 0 when the command ran and
found no error; 1 when a finding is an error (`inspect`, `compare`, `frame`,
`atlas`, `normalize`, `export`, `pack`, `build`, and `browser-report` for a
failing report); 2 for bad arguments or unreadable input. `prompt`, `preview`,
`key`, `resize`, `targets`, `complete`, and `commands` exit 0 or 2. `slicewright commands`
prints every command's arguments, options (type, default, choices, required,
negatable, aliases), exit codes, and examples as JSON, read from the same
definitions the parser runs; `slicewright commands <name>` prints one.

### Shell completion

`slicewright complete <shell>` prints a completion script for bash, zsh, fish,
or PowerShell. Commands, options, enum choices, `--target` names, and image or
JSON paths complete with Tab. The script calls the Node binary and CLI file that
printed it, so generate it from a global install (`npm install -g slicewright`),
not from `npx`, and generate it again after upgrading Node or slicewright.

```bash
# bash (needs the bash-completion package)
mkdir -p ~/.local/share/bash-completion/completions
slicewright complete bash > ~/.local/share/bash-completion/completions/slicewright

# zsh: a directory on $fpath, before compinit runs in ~/.zshrc
mkdir -p ~/.zsh/completions
slicewright complete zsh > ~/.zsh/completions/_slicewright
# ~/.zshrc: fpath=(~/.zsh/completions $fpath); autoload -Uz compinit && compinit

# fish
slicewright complete fish > ~/.config/fish/completions/slicewright.fish
```

```powershell
# PowerShell: load it from your profile
slicewright complete powershell > "$HOME\slicewright-completion.ps1"
Add-Content $PROFILE '. "$HOME\slicewright-completion.ps1"'
```

Open a new shell afterwards. Run `slicewright commands complete` to see the
supported shells and examples as JSON.

### Browser E2E verification

The optional `slicewright/browser` entry point brings the same interaction and
verification API to HTML/CSS elements and Canvas regions. Bind DOM locators or
an application-provided measurement callback, drive real mouse input, then
check rendered pixels, stable geometry, exact text, and explicit content bounds.
It works inside your existing Playwright tests and does not require Phaser.

See the [browser verification guide](docs/browser.md) for installation, both
bindings, a shared scenario, and failure artifacts. The
[browser example](examples/browser-e2e) demonstrates both renderers and injected
failures. Core CLI/library installs do not need Playwright or a browser.

For Playwright Test, import `expect` from `slicewright/playwright` and use
`await expect(target).toMatchUI(checks)`. The [Playwright Test guide](docs/playwright.md)
shows bounded observation retries, negation, soft assertions, and automatic
failure attachments for either renderer.
[Keyboard focus checks](docs/browser.md#keyboard-focus) share the same API for
DOM and Canvas, with explicit focus-visible state and separate pixel assertions.

Review downloaded failure artifacts with the [offline HTML report](docs/browser.md#offline-failure-report).
Apply tolerances only where declared with [regional pixel policies](docs/browser.md#explicit-regional-pixel-policies).

The [baseline workflow example](examples/baseline-workflow) demonstrates explicit
approval and read-only regression tests for responsive English/Korean DOM and Canvas UI.
Use `toMatchUIBaseline()` to compare a named approved baseline through Playwright's
snapshot paths. The [baseline guide](docs/baselines.md) shows how to save an explicitly approved
rendered snapshot, reload it in a later run, and reject incompatible rendering
environments or damaged baseline files.

### Build manifest

`slicewright build ui.build.json` rebuilds a whole set. Paths are relative to
the manifest. Sliced pieces take the `normalize` options (`width`, `height`,
`scale`, `filter`, `crop`, `keep`, `insets`, `padding`, `mode`, `regions`, `tile`,
`tolerance`, `outlierRatio`, `noise`) and optional `targets`. Pieces go to
`pieces/` beside `out` (or `piecesDir`), then are packed into `out`:

```json
{
  "$schema": "./node_modules/slicewright/schema/build-manifest.schema.json",
  "out": "ui/ui.png",
  "css": true,
  "pieces": [
    { "input": "art/dialog.png", "width": 320 },
    {
      "input": "art/button.png",
      "name": "button",
      "width": 160,
      "targets": ["css"],
      "targetSizes": ["120x48", "160x48"]
    },
    { "input": "art/bar.png", "width": 240, "mode": "three" },
    { "input": "art/bubble.png" },
    { "input": "art/bubble-tail.png", "kind": "sprite" }
  ]
}
```

The bubble body stretches as a nine-slice. Its tail keeps its original
canvas and pixels, and the generated Phaser usage draws it with
`this.add.image`. Sprites accept explicit `crop`, `width`, `height`, `scale`,
and `filter` settings. Omitting `kind` uses slice normalization.

Set `targetSizes` on a piece to check the display sizes your UI needs. If any
size fails, the report names the piece and gives its requested, rendered and
minimum sizes. The build exits with code 1 and skips packing. A three-slice
bar keeps its fixed axis, and a plain sprite keeps both prepared dimensions.

The package ships a JSON Schema for the manifest at
`schema/build-manifest.schema.json` (also exported as
`slicewright/build-manifest.schema.json` and served at
`https://unpkg.com/slicewright/schema/build-manifest.schema.json`), so pointing
`$schema` at it gives editors completion and checks; the build ignores the key.
Unknown keys are errors, and every problem is reported at once with its path and
the closest allowed key, for example
`pieces[0].widht is not a key of pieces[0]. Did you mean "width"?`. CLI usage
errors read the same way: a missing flag, a value outside its choices, or a
misspelled flag or command names the fix and exits with code 2. `--watch` builds again whenever the manifest or a
piece's PNG changes and prints one JSON line per build.

### Agent skill

slicewright ships two [Agent Skills](https://agentskills.io) skills. Both
need Node 22 or newer.

| Skill | Use it for |
| --- | --- |
| [`slicewright`](skills/slicewright/SKILL.md) | Making and checking nine-slice and three-slice art (buttons, panels, bars, frames) and exporting it. Runs the CLI through `npx`, so it needs no npm install of its own. |
| [`slicewright-browser`](skills/slicewright-browser/SKILL.md) | Checking rendered HTML/CSS or Canvas UI against approved baselines with `slicewright/browser` and `slicewright/playwright`. Needs the package and Playwright installed in the project under test. |

Keeping them apart means a general browser-testing task does not pull in the
art workflow, and an art task does not load the Playwright guidance.

**Any agent**, with the [`skills`](https://github.com/vercel-labs/skills) CLI
(Node 22.20 or newer). It installs into `.agents/skills/`, which Codex, Cursor,
GitHub Copilot, Gemini CLI, OpenCode, Cline, Amp, and other agents read, links
it for Claude Code, and supports [79 agent targets](https://github.com/vercel-labs/skills#supported-agents):

```bash
npx skills add imjlk/slicewright                    # this project, detected agents
npx skills add imjlk/slicewright -g                 # every project (user scope)
npx skills add imjlk/slicewright -a claude-code -a codex -a cursor -y
npx skills add imjlk/slicewright --agent '*' -y     # every supported agent
npx skills add imjlk/slicewright --list             # show the skills without installing
npx skills add imjlk/slicewright --skill slicewright -y          # art workflow only
npx skills add imjlk/slicewright --skill slicewright-browser -y  # browser checks only
npx skills update                                   # later, to update
```

Without `--skill`, the CLI asks which skills to install; with `-y` it installs
both.

`--agent '*'` skips agents whose skill directory does not exist in the project
yet; `--all` is short for `--skill '*' --agent '*' -y`.

**Claude Code plugin**, from this repository's marketplace:

```text
/plugin marketplace add imjlk/slicewright
/plugin install slicewright@slicewright
/plugin install slicewright-browser@slicewright
```

Each skill is its own plugin; install the ones you need. On Claude Code
2.1.275 or newer, one step also works:
`/plugin install slicewright --marketplace imjlk/slicewright`.

**Manual:** copy or link each skill folder you want into your agent's skill
directory. Create
the directory first; `ln -sfn` replaces an older link instead of nesting one.

```bash
git clone https://github.com/imjlk/slicewright ~/.local/share/slicewright
mkdir -p ~/.claude/skills ~/.agents/skills
ln -sfn ~/.local/share/slicewright/skills/slicewright ~/.claude/skills/slicewright  # Claude Code
ln -sfn ~/.local/share/slicewright/skills/slicewright ~/.agents/skills/slicewright  # Codex, Cursor, …
# The same for skills/slicewright-browser, if you use the browser APIs.
```

A project that installed the package can link
`"$PWD/node_modules/slicewright/skills/<skill>"` the same way; the link
breaks when `node_modules` is removed.

| Agent | User scope | Project scope |
| --- | --- | --- |
| [Claude Code](https://code.claude.com/docs/en/skills) | `~/.claude/skills/` | `.claude/skills/` |
| [Codex](https://developers.openai.com/codex/skills) | `~/.agents/skills/` | `.agents/skills/` |
| [Cursor](https://cursor.com/docs/context/skills) | `~/.cursor/skills/`, `~/.agents/skills/` | `.cursor/skills/`, `.agents/skills/` |

### Phaser 4

```ts
this.load.atlas('ui', 'ui.png', 'ui.json');
this.add.nineslice(400, 300, 'ui', 'panel', 320, 200);
```

Phaser reads the frame's `scale9Borders`, so scenes never hard-code insets.
Keep nine-slice frames untrimmed.

## Layouts and targets

Every result is an engine-neutral layout: each axis is a list of fixed,
stretched, and tiled segments.

With `--watch`, `inspect` refreshes its report and `preview` rewrites its sheet
whenever the PNG or the JSON file passed to `--layout` changes.

| Layout | Meaning | How to get it |
| --- | --- | --- |
| Nine-slice | Corners fixed; edges and center stretch | default |
| Three-slice | Ends fixed; stretches horizontally; height fixed | `--mode three`, or rows that never repeat |
| Vertical three-slice | Ends fixed; stretches vertically; width fixed | `--mode three-vertical`, or columns that never repeat |
| Tiled axis | A span repeats instead of stretching | `--tile x/y/xy`, or edges that repeat a pattern |
| Multiple regions | Several stretch spans per axis around fixed detail | `--regions multi` (preview only). Draw a crest or tail as its own sprite on a nine-slice, three-slice, or vertical three-slice body. Repeat the finding's `--mode three` or `--mode three-vertical` on later commands when the body is not a nine-slice. Save any `normalize` report and pass it back with `--layout report.json` |

| Target | Nine | Three | Vertical three | Multi | Tiling |
| --- | --- | --- | --- | --- | --- |
| `phaser` | ✓ | ✓ | emulated | ✗ | per axis |
| `css` | ✓ | ✓ | ✓ | ✗ | per axis, nearest tile count |
| `unity` (experimental) | ✓ | emulated | emulated | ✗ | both axes, last tile clipped |
| `defold` (experimental) | ✓ | emulated | emulated | ✗ | ✗ |
| `godot` (experimental) | ✓ | emulated | emulated | ✗ | per axis, tile fit |

Emulated means zero insets on the fixed axis; keep that axis at its size.

**Content padding** is separate from the insets: an ornate frame's corners can
reach far past its border, so text may start much closer to the edge than the
stretch spans do. It is detected from the frame's inner edge (or given with
`--padding l,r,t,b`), stored in the Phaser frame as
`customData.slicewright.contentPadding`, and written to CSS as `border-width`
while `border-image-width` keeps the art at its slices.
Anything a target cannot represent is reported instead of exported.

### Engine support

slicewright targets **Phaser 4**, with CSS `border-image` alongside it for DOM
UI; both are rendered in the real engine by `pnpm engine:check`.

**Experimental**: `unity`, `defold`, and `godot` follow each engine's
documented format but are not run in the engine yet, and every export says so
with a `target.experimental` finding.

- `unity` prints `TextureImporter.spriteBorder` in Unity's order
  (`x = left, y = bottom, z = right, w = top`) with an editor-script line. It
  writes no file and never edits `.meta` files.
- `defold` prints `slice9` (left, top, right, bottom) for a sprite or GUI box
  node.
- `godot` writes a Godot 4 `StyleBoxTexture` `.tres` and prints the matching
  `NinePatchRect` properties. Its texture path is `res://` plus the image's
  path from where you run it, so run it from the Godot project root or pass
  `--image-ref res://…`.

Other engines (Android nine-patch, GameMaker, Cocos, Pixi.js, Bevy, and so on)
are **not supported**.

**Pull requests are welcome** for new targets, ideally with a way to render the
output in that engine. [`docs/extending.md`](docs/extending.md) explains how
to add a target or a layout feature; a target starts as `experimental` until
the engine check renders it.

## How it decides

The behavior contract is [`docs/spec.md`](docs/spec.md). In short: two
adjacent columns match when their premultiplied pixels differ by at most the
tolerance; the longest run of matching columns is the horizontal stretch span,
and rows work the same way. Generated art is noisy, so each axis measures its
interior noise floor and raises its tolerance to match. Edges that repeat a
pattern tile instead of stretching; edges with non-repeating detail are
reported rather than guessed.

The samples in [`examples/real`](examples/real) are real model output and are
checked in real renderers:

```bash
pnpm engine:check
```

renders every sample as a Phaser 4 NineSlice and as its exported CSS
`border-image` in headless Chrome. It checks the sizes and insets Phaser read,
compares every Phaser and CSS render with slicewright's own renderer, compares
rebuilt textures with their sources, and checks that the tiling the Phaser
usage passes matches what detection finds (a tiled rope sample covers it).

## Development

With [mise](https://mise.jdx.dev) and pnpm available, run from the clone:

```bash
mise trust
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm check
mise exec -- pnpm build
```

`.mise.toml` pins Node and Go. `mise exec` uses those versions without shell
activation or a manually exported `GOROOT`; pnpm uses the version in
`packageManager`. The config can load before Go is installed. Once installed,
`TTSC_GO_BINARY=go` selects mise's Go from `PATH`, keeping it aligned with
`GOROOT` for native plugin compilation.

[docs/commands.md](docs/commands.md) is every command's `--help`, generated
from the definitions by gunshi's `generate()`. After changing a command or an
option, run `pnpm docs:commands`; `pnpm test` fails while the page is stale.

The checked-in `.mcp.json` starts `ttsc-graph` through `mise exec -- pnpm exec`,
using the installed `@ttsc/graph` and `ttsc` versions from the lockfile. Complete
the install above before starting the MCP client, launch it with this clone as
its working directory, and make `mise` and pnpm available on the client's
`PATH`. Restart an already-running graph server after changing this config.
For clients configured separately, use the same command and arguments rather
than an unpinned `npx` download. No `TTSC_GRAPH_BINARY` override is needed.

The toolchain is [ttsc](https://ttsc.dev) on TypeScript 7:

- `pnpm check`: type check, `@ttsc/lint`, formatting, and the
  `@ttsc/evidence` graph in one compile.
- `pnpm test`: `node:test` suites run through `ttsx`.
- `pnpm fix` / `pnpm format`: apply lint and format fixes.
- `pnpm build`: emit `dist` with the typia transform.
- `pnpm engine:check`: render `examples/real` in Phaser 4 and CSS (needs
  Chrome; `SLICEWRIGHT_CHROME_CHANNEL` picks another Playwright channel).
- `pnpm browser:check`: after `pnpm build`, install the packed package in a
  fresh consumer project and run shared HTML/CSS and Canvas interaction tests
  in Chromium, Firefox, and WebKit, including injected failures. Artifacts go to
  `.slicewright/browser-e2e/`.
- `pnpm playwright:check`: after `pnpm build`, verify the optional matcher in a
  clean consumer using three browser projects in the real Playwright Test runner. Expected failures and
  their attachments are checked under `.slicewright/playwright-e2e/`.
- `.mcp.json` registers the `@ttsc/graph` MCP server for agents.

Install the locked browser engines before either consumer check with
`pnpm exec playwright install chromium firefox webkit` (add `--with-deps` on Linux).

CI runs the checks, tests, build, packed browser scenarios, and engine renders on
Linux and native Windows.
The repository's `.gitattributes` keeps text files at LF even when Windows Git
uses `core.autocrlf=true`; CRLF compiler input otherwise fails the format check.
Use Node 22 or newer in the shell running pnpm, including PowerShell.

The first compiler invocation builds native plugins and can take several
minutes. Under mise it uses the pinned Go toolchain; otherwise ttsc defaults to
its bundled Go SDK. Run the initial commands sequentially; later runs reuse
`node_modules/.cache/ttsc`.

With no cache overrides, ttsc keeps compiled plugins in
`node_modules/.cache/ttsc/plugins` and Go build objects in
`node_modules/.cache/ttsc/go-build`. The CLI and graph server use the same
defaults. There is no need to set `GOROOT`, `GOCACHE`, or `GOMODCACHE` in this
repository. Go manages its module cache separately.

Optional overrides belong in the gitignored `.mise.local.toml`. For example,
to share Go build objects across this repository's worktrees:

```toml
[env]
TTSC_GO_CACHE_DIR = "{{ xdg_cache_home }}/slicewright/go-build"
```

The [mise cache-directory template](https://mise.jdx.dev/templates.html#variables)
does not require a `HOME` environment variable. `TTSC_GO_CACHE_DIR` takes
precedence over an inherited `GOCACHE`; absent both,
the project-local default is used. `TTSC_CACHE_DIR` can relocate the entire
ttsc cache root. Prefer dedicated absolute paths for either override. Explicit
cache paths opt out of the corresponding automatic cache pruning, so manage
their disk usage yourself. These are ttsc-owned caches: `ttsc clean` can remove
them, including a shared `TTSC_GO_CACHE_DIR`. Leave the defaults for isolated,
automatically managed worktrees.

Filesystem tests use directory junctions on Windows, so the packing and manifest
overwrite checks run without administrator privileges. One separate file-symlink
test explicitly skips only when Windows refuses link creation with `EPERM`.
Enable Developer Mode or use a session with symlink privileges to run that case
too; the remaining tests still run normally.

Every H2 in `docs/spec.md` is a requirement. The build fails until a source
function and a test function cite it with `@evidence` and an
`@evidenceReview` that says what was checked, fingerprinted so it expires when
the section changes. See [AGENTS.md](AGENTS.md).

The CLI is built on [gunshi](https://gunshi.dev).

The core is pure TypeScript over RGBA buffers. PNG input and output use
[fast-png](https://github.com/image-js/fast-png), which has no native code.

## Roadmap

- Approximate-period tiling for hand-drawn patterned edges.
- Settle the detection toward a 1.0; until then, 0.x releases on
  [npm](https://www.npmjs.com/package/slicewright) may change behavior.

## License

MIT
