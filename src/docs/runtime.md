# Desktop runtime

## Desktop process

Electrobun runs the React renderer in a native webview and the main process
in Bun. The renderer sends requests and receives events through native
Electrobun RPC. The main process validates requests and owns native operations
such as the folder chooser. It opens valid HTTP and HTTPS links from chat
content in the default browser.

On quit, the main process requests that active turns stop, waits for pending
Ashtray saves, closes the Codex connection, and saves pending preferences.

## Codex process

The main process checks the bundled package before it starts Codex. The
package must match the pinned version and target. The verifier checks the
required files, the SHA-256 digest of each listed file, and access to the
Codex executable. See [Build and install Principia](../../ci/docs/build.md).

The main process starts `codex app-server --listen stdio://` as a child
process. It sends one JSON-RPC message per line. The `initialize` request and
`initialized` notification come before other requests. The transport allows
128 pending requests. If a request exceeds 30 seconds, the transport
disconnects and rejects pending requests.

## Telete process

Principia verifies the packaged Telete executable and installs a copy in its
private profile for managed CI. It keeps each installed executable at a
distinct versioned path. Detached Telete processes can use their original
executable to start more work when Principia quits or the app bundle changes.

Keep these executable copies and the repository's queue state while jobs can
continue. Principia stores job links, approved configs, and observed results
in its private profile. See [Ashtray drafts](ashtray.md) for CI status and
actions.

## Profile

Principia uses its own application data directory. It sets `CODEX_HOME` to
the `codex` directory in that profile. It uses `workspace` in the same profile
as the default working directory. The app writes `codex/config.toml` when it
sets up the profile. The configuration selects ChatGPT sign-in and the system
credential store.

See [Chats, projects, and permissions](conversations.md) for project folders,
saved chat state, and the permissions available for a turn.

## Sign in

1. Select **Sign in with ChatGPT**.
2. Complete sign-in in your default browser.
3. Return to Principia.

Codex stores the session credentials in macOS Keychain. Usage follows your
ChatGPT plan and workspace settings. See
[Codex authentication](https://learn.chatgpt.com/docs/auth).

Select **Cancel sign-in** to stop a pending sign-in. To sign out, select
**Codex** in the sidebar when it shows **Connected**. Select **Sign out**.

## Recovery

Select **Reconnect** if the Codex process disconnects. Principia checks
recent saved history for uncertain turns with a known thread. Check the chat
history before you resend a message.

If the bundled package is missing or fails verification, replace the app
with a verified build. See [Build and install Principia](../../ci/docs/build.md).
