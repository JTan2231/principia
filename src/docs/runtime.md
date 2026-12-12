# Desktop runtime

## Remote access

Use [Devices](devices.md) to start a private host or connect from Arch.
The host accepts signed requests through a foreground Tailscale Serve
session. The local desktop can run without Tailscale.

## Desktop process

Electrobun runs the React renderer in a native webview and the main process
in Bun. The renderer sends requests and receives events through native
Electrobun RPC. The main process validates requests and owns native operations
such as the folder chooser. It opens valid HTTP and HTTPS links from chat
content in the default browser.

Each [Framebook tab](framebook.md) runs in a separate local document. A
dedicated message port connects the editor to the renderer. The main
process keeps the authorized path and revision for each editor.

On quit, Principia first checks the open Framebook editors for unsaved
changes. After confirmation, the main process stops polling and closes
the editor, Active jobs server and job reports. It requests that active
turns stop. It waits for pending Ashtray saves and chat deletions before
it closes the Codex connection. It then finishes managed CI operations
and settings writes and removes session image copies.

See the [file ownership index](../filesystem/ownership.md) for the owner,
readers and cleanup procedure for each location.

See [Managed CI operation](managed-ci/operation.md) for the bundled Telete
executable and the lifetime of CI jobs.

## Codex process

The main process checks the bundled package before it starts Codex. The
package must match the pinned version and target. The verifier checks the
required files, the SHA-256 digest of each listed file, and access to the
Codex executable. See [Build and install Principia](../../ci/docs/build.md).

The main process starts `codex app-server --listen stdio://` as a child
process. It sends one JSON-RPC message per line. The `initialize` request and
`initialized` notification come before other requests. The transport allows
128 pending requests. A timeout for a quota request or an automatic chat
name read or write affects only that request. The connection stays open.
For other requests, the transport disconnects after 30 seconds without a
reply and rejects pending requests.

### Chat naming

For each [automatic chat name](conversations.md#automatic-chat-names),
Principia starts a separate Codex App Server with the verified executable
and the current sign-in. It uses `gpt-6-luna` in a temporary, read-only
thread in the profile workspace. Principia disables project instructions,
tools, MCP servers, and delegation for this request.

Principia closes the temporary connection when the request ends. It uses
the main connection to read the original thread name and save the title
if the chat is still unnamed. The full operation has a 30-second limit.
Sign-out, disconnection, and shutdown cancel pending requests.

## Profile

Principia uses its own application data directory. It sets `CODEX_HOME` to
the `codex` directory in that profile. It uses `workspace` in the same profile
as the default working directory. The app writes `codex/config.toml` when it
sets up the profile. The configuration selects ChatGPT sign-in and the system
credential store.

The profile configuration registers the `principia` and `ashtray` MCP
servers. Codex starts both servers over standard input and output with
the app's bundled Bun runtime. The [Ashtray server](../../apps/ashtray/docs/mcp.md#use-ashtray-in-principia)
uses the chat permissions and workflow to select its tools. Principia
supplies the profile's Ashtray directory and the chat's
[store](../../apps/ashtray/docs/storage.md#store-locations). The project ID
selects the store even when Codex works in a temporary CI worktree.

Chats and delegated agents can
[search saved records](../../tools/search/docs/search.md#search-with-codex)
and [read active jobs](../../tools/active-jobs/docs/active-jobs.md#ask-codex).

Each desktop instance serves Active jobs on a private Unix socket. It
publishes the socket address in the profile's `active-jobs` directory.
The desktop removes its own address and socket on quit. The CLI and MCP
tool ignore addresses for sockets that have closed.

See [Chats, projects, and permissions](conversations.md) for project folders,
saved chat state, and the permissions available for a turn.

## Sign in

1. Select the **Codex** status row in the sidebar on the host Mac to open
   **Codex and device**.
2. Select **Sign in with ChatGPT** under **Codex connection**.
3. Complete sign-in in your default browser.
4. Return to Principia. Check for **Connected**.

Codex stores the session credentials in macOS Keychain. Usage follows your
ChatGPT plan and workspace settings. See
[Codex authentication](https://learn.chatgpt.com/docs/auth).

Select **Cancel sign-in** under **Codex connection** to stop a pending sign-in.

To sign out, select the **Codex** status row in the sidebar. Select
**Sign out** under **Codex connection**. Select **Sign out** again to confirm.

## Check your Codex quota

Find **Codex** in the sidebar. Each quota window shows the percentage
remaining. If Codex supplies a reset time, Principia shows it in your local
time zone. If the quota request fails, the sidebar shows **Quota unavailable**.
You can continue to use chat.

Enter `/status` in an interactive Codex CLI session to see the limits for
the account signed in to that session.
See [Codex CLI slash commands](https://developers.openai.com/codex/cli/slash-commands/#inspect-the-session-with-status).

## Recovery

If the Codex process disconnects, select the **Codex** status row in the
sidebar on the host Mac. Select **Reconnect** under **Codex connection**. See
[Turn delivery](conversations.md#turn-delivery) for stop behavior and
message recovery.

If the bundled package is missing or fails verification, replace the app
with a verified build. See [Build and install Principia](../../ci/docs/build.md).
