# Ashtray drafts

An Ashtray draft describes proposed changes by system pair, layer, and type
of change. Codex generates the proposal. Principia saves the draft through
the Ashtray command-line tool and displays it in the source chat. Approve a
saved draft to start implementation in that chat.

## Create a draft

1. Install the Ashtray command-line tool.
2. Select **New chat** or start a [chat in a project folder](conversations.md#project-folders).
3. Select **Ashtray draft** in **Chat type**.
4. Describe the proposed changes. Select **Send message**.

Review permissions before you send a draft request. The [chat permission
modes](conversations.md#permissions) also apply to drafting.

When the chat shows **Saved to Ashtray**, select a layer. Select **Add**,
**Modify**, or **Remove** to see that type of change. The matrix shows a
change within one system on the diagonal. It shows a change that involves
two systems in the cell for that pair.

## Approve a draft

1. Open the chat that contains the saved draft. Review the changes.
2. Select **Ask for Approval** or **Full Access** in **Implementation permissions**.
3. Enter any implementation notes in **Approval comments (optional)**.
4. Select **Approve**.

Codex uses the original request, the saved draft, and any approval comments in
a new turn. Principia keeps your comments if sending the approval fails.

The implementation uses the same working directory as the draft. Follow
progress in **Chat log**. Select **Stop response** to stop an active implementation.

If Codex disconnects during implementation, select **Reconnect**. Check
**Chat log** before you approve again. A completed implementation with write access
ends the approval workflow. If an older implementation completed with
**Read-only**, select a mode with write access and select **Approve again**.

## Recover a draft save

Principia looks for the `ashtray` command on its process path and in
`~/.local/bin` and `~/.cargo/bin`. If Principia cannot find it, install the
tool and select **Retry saving draft**. Use the same action after you correct
other save failures. It saves the completed Codex response without another
drafting turn.

If Codex returns an invalid draft, send a new draft request. A failed save
with **Retry saving draft** available must be resolved before the chat can
accept another message.

## Stored drafts

Ashtray stores the draft at `~/.ashtray/<draft-name>.json`. Principia uses the
draft name and the chat ID to derive a stable file name. If that file already
contains the same draft, Principia uses it. A file with different content
causes the save to fail.

Principia retains the saved draft and implementation state in its local chat
metadata. Each Ashtray chat can have one saved draft. Start a new chat to
make another proposal. When you delete a chat, its saved draft file stays
in Ashtray.
