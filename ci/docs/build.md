# Build and install Principia

## Run from source

Use an Apple silicon Mac. Install Node.js, Python 3.12 or later, Git, and the
Xcode command-line tools. Install Rustup and jq. Install the Bun version in
[`package.json`](../../package.json).

Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run desktop:prepare
bun run codex:prepare
bun run telete:prepare
bun run dev
```

`desktop:prepare` prepares Electrobun. `codex:prepare` prepares the bundled
Codex App Server. The source launcher verifies that package before it starts
Electrobun. `telete:prepare` prepares the bundled Telete executable and
manual. Follow the [sign-in procedure](../../src/docs/runtime.md#sign-in)
once Principia opens.

Hutch and Electrobun each require their configuration module to export a
configuration object. Both files use the TypeScript `export =` form. This
form works with Bun and passes all Oxlint export rules.

## Prepare the Codex package

The preparation command uses the release version and Apple silicon target in
[`src/main/pin.ts`](../../src/main/pin.ts). It downloads the release archive
and checks its SHA-256 digest before it extracts the required files. It records
a digest for each bundled file in `principia-pin.json`. The command saves the
package in `.local/codex` and reuses it when verification succeeds.

Run `bun run codex:prepare` again if the package is missing or fails
verification. Rebuild the app to replace an invalid packaged copy.

## Prepare the Telete package

`scripts/telete-commit` selects the exact Telete commit. The build uses a
matching commit from `~/rust/telete` when available. Set
`PRINCIPIA_TELETE_SOURCE` to a Git checkout or remote that contains the pin
to use another source. When the local checkout has only the base commit,
the build fetches that base from the checkout. Otherwise it fetches the
base from upstream Telete. It applies the incremental Git bundle in
`scripts/telete-source` for the pinned features, including submission
ownership and operation process records.

`telete:prepare` runs `scripts/prepare-telete.sh`. It builds Telete for
Apple silicon with the pinned source's Rust toolchain and Cargo lock file. It signs the executable and records its
SHA-256 digest in the package manifest. The package includes the Telete
manual and [license records](../../legal/README.md#distribution).

## Build Ashtray

Edit the [Ashtray app](../../apps/ashtray/README.md) in `apps/ashtray/`.
Use the root Bun version, package manifest, TypeScript configuration,
and Oxlint rules. Ashtray uses only Bun and operating system APIs. Its
[Unicode data](../../legal/README.md) ships with the app.

Run [Check and build](#check-and-build) from the repository root.
The build bundles the CLI and MCP entry points to check their imports.
Electrobun includes the store in the main process and copies the app
to `Contents/Resources/app/ashtray`. Both entry points use relative
imports within that directory. See [Start the CLI](../../apps/ashtray/docs/commands.md#start-the-cli)
and [Start a standalone server](../../apps/ashtray/docs/mcp.md#start-a-standalone-server)
for source and installed commands.

## Build Framebook

Edit the [Framebook source](../../apps/framebook/README.md) in
`apps/framebook/`. Commit the changes with the related desktop changes
in Principia. The editor uses the root `package.json` and `bun.lock`.

Run [Check and build](#check-and-build) from the Principia repository root.
Principia CI runs the same lint, type check, and build commands for the
desktop app and Framebook.

Electrobun builds the editor from
[`src/view/framebook-editor.ts`](../../src/view/framebook-editor.ts).
It copies [the stylesheet](../../apps/framebook/frontend/styles.css) to
`views/framebook/styles.css` in the app.

## Check and build

Complete the setup in [Run from source](#run-from-source) through
`bun run telete:prepare`. Run the local checks and build from the repository
root.

```sh
bun run lint
bun run typecheck
bun run build
```

The build verifies the Codex package and the signed Telete executable
before packaging. It verifies the bundled copies and the Framebook assets.
It verifies the architecture of the canvas module and signs that module.
It then applies and verifies a local ad hoc signature for the app.
The signed app is `build/dev-macos-arm64/Principia-dev.app`.

## Install a signed build

Run `./ci/install.sh` from the repository root after the build succeeds.
The installer verifies the app signature, bundle identifier, and launcher
before it installs the app as `~/Applications/Principia.app`. It replaces an
existing Principia app only after the new copy passes verification. Pass
`--applications-dir PATH` to select another directory.

Read the [distribution requirements](../../legal/README.md#distribution)
before distributing a build.
