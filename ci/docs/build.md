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

`telete:prepare` builds for Apple silicon with the pinned source's Rust
toolchain and Cargo lock file. It signs the executable and records its
SHA-256 digest in the package manifest. The package includes the Telete
manual and [license records](../../legal/README.md#distribution).

## Update Framebook

The repository includes the Framebook source at the
[pinned commit](../../vendor/framebook/COMMIT). The build and installed
app use this copy. You only need a Framebook checkout to update the pin.

1. Select the new commit in the Framebook checkout.
2. Run these commands from the Principia repository root. Use the full
   commit ID in place of `COMMIT_ID`.

   ```sh
   source_dir="$HOME/ts/framebook"
   revision=$(git -C "$source_dir" rev-parse --verify 'COMMIT_ID^{commit}')
   git -C "$source_dir" archive "$revision" src/core src/frontend src/io src/shared |
     tar -xf - -C vendor/framebook --strip-components 1
   printf '%s\n' "$revision" > vendor/framebook/COMMIT
   git -C "$source_dir" ls-tree -r --name-only "$revision" src/core src/frontend src/io src/shared
   ```

3. Compare the list with the four directories in `vendor/framebook`.
   Remove obsolete files. Keep the upstream source unchanged.
4. Update the Principia host for changes to `shared/editorHost.ts` and
   the file operations. Check the editor title indicator and menu commands.
5. Match the canvas dependency in `package.json` to the pinned source.
   Update `bun.lock`, the [license records](../../legal/README.md), and
   the native module paths if necessary.
6. Run [Check and build](#check-and-build). Commit the snapshot and pin
   with the integration changes.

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
