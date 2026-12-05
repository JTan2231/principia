# Principia

Principia is a local desktop chat application for Apple silicon Macs. It uses Electrobun 2.0.8, Bun 1.4.4, React 19.3.1, and TypeScript. It runs Codex App Server from commit `a4f5ee362b77f5d11d0ddd4a82d408f2d8fe08dc`.

## Run locally

1. Install Bun 1.4.4, Python 3.12 or later, Git, Rustup, and the Xcode command-line tools.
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

See the [distribution notes](legal/README.md) before distributing a build.
