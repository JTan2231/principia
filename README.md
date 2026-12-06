# Principia

Principia is a local desktop chat application for Apple silicon Macs. It uses Electrobun 2.0.8, Bun 1.4.4, React 19.3.1, and TypeScript. It bundles [Codex App Server 0.174.0](https://github.com/openai/codex/releases/tag/rust-v0.174.0).

## Run locally

1. Install Bun 1.4.4, Node.js, Python 3.12 or later, Git, and the Xcode command-line tools.
2. From this directory, run the commands below.

```sh
bun install --frozen-lockfile
bun run desktop:prepare
bun run codex:prepare
bun run dev
```

3. In Principia, select **Sign in with ChatGPT** and continue in your default browser. Codex stores the session in the macOS Keychain. Usage follows your ChatGPT plan and workspace settings. [Codex authentication](https://learn.chatgpt.com/docs/auth)

`bun run codex:prepare` downloads the pinned Codex release and checks its SHA-256 digest before extracting the package to `.local/codex`. It records a digest for each bundled file and reuses a verified local package on subsequent runs.

## Data and operations

Codex owns persistent threads, turn history, names, and archive state in the Principia profile. The profile has its own `CODEX_HOME` and working directory. The renderer uses the native Electrobun RPC channel to request operations from the main process.

Use **Add folder** under **Projects** in the sidebar to register an existing directory, then start a chat from that folder. Codex uses the directory as that chat’s working directory, including when you reopen or branch the chat. If the folder becomes unavailable, make it available again before retrying the message.

The **Archive** action moves a conversation to archived history. **Delete** removes the local thread. Use your ChatGPT account's data controls for service-side settings. [ChatGPT data controls](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt)

Use **Edit in a new chat** or **Regenerate in a new chat** to start from the history before a turn. **Remove turns** removes the selected turn and every later turn from a paginated chat. Codex can block deletion of a chat while a branch depends on its history.

## Verify and build

```sh
bun run lint
bun run typecheck
bun test
bun run build
```

The build verifies the Codex package and creates `build/dev-macos-arm64/Principia-dev.app` with a local ad hoc signature. The desktop application checks the packaged copy before it starts Codex.

Install an existing signed build with `./ci/install.sh`. It verifies the app and installs it as `~/Applications/Principia.app`. Pass `--applications-dir PATH` to choose another directory.

See the [distribution notes](legal/README.md) before distributing a build.

## CI and local deployment

Install Telete 0.8.3 or later, ShellCheck, and `jq` in addition to the local development tools. CI uses the Bun version in `package.json`. If the Bun on `PATH` differs, CI can use the matching toolchain already installed by Hutch under `~/.hutch/toolchains/bun/`.

Submit committed source through Telete. A normal job installs dependencies from the lockfile, runs ShellCheck, type-aware Oxlint, TypeScript, and tests, then builds and verifies the signed app. It installs that same app as `~/Applications/Principia.app`. Integrate branches separately from deployment.

```sh
./ci.sh submit --follow
./ci.sh --check-only submit --follow
```

Use the second command to run the same checks and build without installing. Both commands default to `HEAD` and accept a revision after `submit`. Omit `--follow` to submit in the background, then use `./ci.sh status JOB` or `./ci.sh wait JOB` with the returned job ID.

Submissions from a Codex chat with a Codex CLI available get one automatic repair attempt after an ordinary check failure. Codex edits Telete's private checkout, then Telete checks the repair commit and uses it for any requested installation. If the repaired commit fails its checks, use `./ci.sh status JOB` to find the result ref, commit a fix based on it, and run `./ci.sh repair JOB REVISION` to continue the same job.

Background submissions from a Codex chat with `codex queue --resume` support also wake the submitting chat every three minutes while the job can progress. Use `--follow` when you want to observe the job directly.

CI reuses the verified Codex package under `~/Library/Caches/Principia/ci`. Set `PRINCIPIA_CI_CACHE` to the absolute path of another cache directory. Telete builds the app in the job's private checkout.
