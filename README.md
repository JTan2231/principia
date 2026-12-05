# Principia

Principia is a local desktop chat application for Apple silicon Macs. It uses Electrobun 2.0.8, Bun 1.4.4, React 19.3.1, and TypeScript. It runs Codex App Server from commit `a4f5ee362b77f5d11d0ddd4a82d408f2d8fe08dc`.

## Run locally

1. Install Bun 1.4.4, Node.js, Python 3.12 or later, Git, Rustup, and the Xcode command-line tools.
2. Put a clean copy of the pinned Codex checkout at `~/rust/codex`. To use a different path, set `PRINCIPIA_CODEX_SOURCE` to that path.
3. From this directory, run the commands below. The first Codex build downloads dependencies and builds native executables. Cargo uses `.local/cargo-target` for build output.

```sh
bun install --frozen-lockfile
bun run desktop:prepare
bun run codex:prepare
bun run dev
```

4. In Principia, select **Sign in with ChatGPT** and continue in your default browser. Codex stores the session in the macOS Keychain. Usage follows your ChatGPT plan and workspace settings. [Codex authentication](https://learn.chatgpt.com/docs/auth)

`bun run codex:prepare` builds the Rust executables with the toolchain in the Codex checkout. It uses the upstream builder to get the pinned V8 and ripgrep artifacts and to assemble the package. It calculates SHA-256 digests for package files and installs the verified package at `.local/codex`. It reuses a valid local package on subsequent runs.

## Data and operations

Codex owns persistent threads, turn history, names, and archive state in the Principia profile. The profile has its own `CODEX_HOME` and working directory. The renderer uses the native Electrobun RPC channel to request operations from the main process.

The **Archive** action moves a conversation to archived history. **Delete** removes the local thread. Use your ChatGPT account's data controls for service-side settings. [ChatGPT data controls](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt)

Use **Edit in a new chat** or **Regenerate in a new chat** to start from the history before a turn. **Remove turns** removes the selected turn and every later turn from a paginated chat. Codex can block deletion of a chat while a branch depends on its history.

## Verify and build

```sh
bun run typecheck
bun test
bun run build
```

The build verifies the Codex package and creates `build/dev-macos-arm64/Principia-dev.app` with a local ad hoc signature. The desktop application checks the packaged copy before it starts Codex.

Install an existing signed build with `./ci/install.sh`. It verifies the app and installs it as `~/Applications/Principia.app`. Pass `--applications-dir PATH` to choose another directory.

See the [distribution notes](legal/README.md) before distributing a build.

## CI and local deployment

Install Telete 0.8.3 or later, ShellCheck, and `jq` in addition to the local development tools. CI uses the Bun version in `package.json`. If the Bun on `PATH` differs, CI can use the matching toolchain already installed by Hutch under `~/.hutch/toolchains/bun/`.

Submit committed source through Telete. A normal job installs dependencies from the lockfile, runs ShellCheck, TypeScript, and tests, then builds and verifies the signed app. It installs that same app as `~/Applications/Principia.app`. Integrate branches separately from deployment.

```sh
./ci.sh submit --follow
./ci.sh --check-only submit --follow
```

Use the second command to run the same checks and build without installing. Both commands default to `HEAD` and accept a revision after `submit`. Omit `--follow` to submit in the background, then use `./ci.sh status JOB` or `./ci.sh wait JOB` with the returned job ID.

CI reuses the verified Codex package and Cargo build output under `~/Library/Caches/Principia/ci`. Set `PRINCIPIA_CI_CACHE` to the absolute path of another cache directory. Telete builds the app in the job's private checkout.
