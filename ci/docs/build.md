# Build and install Principia

## Run from source

Use an Apple silicon Mac. Install Node.js, Python 3.12 or later, Git, and the
Xcode command-line tools. Install the Bun version in
[`package.json`](../../package.json).

Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run desktop:prepare
bun run codex:prepare
bun run dev
```

`desktop:prepare` prepares Electrobun. `codex:prepare` prepares the bundled
Codex App Server. The source launcher verifies that package before it starts
Electrobun. Follow the [sign-in procedure](../../src/docs/runtime.md#sign-in)
once Principia opens.

## Prepare the Codex package

The preparation command uses the release version and Apple silicon target in
[`src/main/pin.ts`](../../src/main/pin.ts). It downloads the release archive
and checks its SHA-256 digest before it extracts the required files. It records
a digest for each bundled file in `principia-pin.json`. The command saves the
package in `.local/codex` and reuses it when verification succeeds.

Run `bun run codex:prepare` again if the package is missing or fails
verification. Rebuild the app to replace an invalid packaged copy.

## Check and build

Complete the setup in [Run from source](#run-from-source) through
`bun run codex:prepare`. Run the local checks and build from the repository
root.

```sh
bun run lint
bun run typecheck
bun test
bun run build
```

The build verifies the Codex package before packaging and verifies the copy
inside the bundle. It applies and verifies a local ad hoc signature.
The signed app is `build/dev-macos-arm64/Principia-dev.app`.

## Install a signed build

Run `./ci/install.sh` from the repository root after the build succeeds.
The installer verifies the app signature, bundle identifier, and launcher
before it installs the app as `~/Applications/Principia.app`. It replaces an
existing Principia app only after the new copy passes verification. Pass
`--applications-dir PATH` to select another directory.

Read the [distribution requirements](../../legal/README.md#distribution)
before distributing a build.
