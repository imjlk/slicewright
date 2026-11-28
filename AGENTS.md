# Agent Instructions

slicewright prompts, inspects, and previews nine-slice and three-slice game UI
art. It is a CLI, a library, and two agent skills: `skills/slicewright` for the
art workflow and `skills/slicewright-browser` for the browser/Playwright
regression APIs.

## Toolchain

- TypeScript 7 through `ttsc`. Run TypeScript entry points with `ttsx`, never
  `tsx` or `ts-node`.
- Lint and format with `@ttsc/lint` only. `lint.config.js` is the single lint
  config; do not add ESLint or Prettier.
- typia validates untrusted JSON (atlases). Prefer a typia call over a
  hand-written shape check.
- Use the `ttsc-graph` MCP server (`.mcp.json`) before broad source
  exploration.

## Spec and evidence

`docs/spec.md` is the contract. Each H2 is a requirement that `@ttsc/evidence`
enforces in `pnpm check`:

- Behavior changes start in `docs/spec.md`.
- An exported function in `src/` and an exported test function in
  `test/*.test.ts` must each cite every H2 with `@evidence docs/spec.md#<slug> <why>`.
- Every citation carries `@evidenceReview docs/spec.md#<slug> #<fingerprint>
  <what you checked>`. The fingerprint comes from the build error and expires
  when the section changes; re-check the code before renewing it. Write only
  what you actually read or ran. Never add a tag just to clear an error; fix
  the code or the spec instead.

## Code boundaries

- The core works on straight-alpha RGBA8 `Raster` values and stays pure
  TypeScript. Do not add native image dependencies to the core; put any future
  heavy image backend behind an optional adapter.
- slicewright does not call image generation APIs. Prompt planning produces
  text; generation belongs to the agent's own tools.
- The CLI uses gunshi with its header off. Reports print JSON to stdout and
  `complete` prints a shell script. Keep exit codes 0 for success, 1 for error
  findings, and 2 for usage or input failures.
- Detection produces an engine-neutral `SliceLayout`; renderers and targets
  read only the layout. Engine specifics live in `src/targets/`, declared
  through capabilities. See `docs/extending.md` before adding a layout
  feature or a target.
- Behavior is judged on real generated art too, not only fixtures: rerun
  `pnpm engine:check` and look at `preview` sheets for `examples/real` after
  detection changes.

## Commands

- `pnpm check`
- `pnpm test`
- `pnpm build`
- `pnpm fix`
- `pnpm examples` regenerates `examples/*.png` from the test fixtures.
- `pnpm engine:check` renders `examples/real` in Phaser 4 and CSS through headless Chrome.

## Releasing

Releases go through Sampo (`.sampo/config.toml`), as in mpgd-kit:

- A PR that changes the published package's behavior, public API, CLI, skill,
  or package metadata adds a changeset in `.sampo/changesets/` (`pnpm
  sampo:add`, or a file with `npm/slicewright: patch|minor|major` front matter
  and a user-facing description). Use a plain bump so the Sampo bot detects
  the changeset on the PR. For docs-only, CI-only, and example-only PRs, say
  in the PR summary that a changeset is unnecessary.
- After CI passes on `main`, `.github/workflows/release.yml` runs Sampo: with
  pending changesets it opens or updates the release PR (`release/main`),
  which bumps `package.json` and `CHANGELOG.md`; never edit those two by hand
  for a release.
- Merging the release PR publishes to npm through Trusted Publishing (OIDC,
  with provenance) the `dist` a separate build job checked and built, and creates
  the `v<version>` tag and GitHub release. Merge the release PR after the
  other PRs meant for that release.
- 0.1.0 was published by hand; npm already lists this repository's
  `release.yml` as the package's Trusted Publisher.
