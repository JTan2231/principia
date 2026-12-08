# Ashtray drafts

An Ashtray draft describes proposed changes by system pair, layer, and type
of change. Codex generates the proposal. Principia saves the draft through
the Ashtray command-line tool and displays it in the source chat. Approve a
saved draft to start implementation in that chat.

## Set drafting guidelines

1. Select **Ashtray guidelines** in the sidebar.
2. Enter guidelines for Codex. For example, enter “Use only two layers:
   technical and product.”
3. Select **Save**.

Principia starts with an empty field. You can enter up to 65,536 characters.
Principia stores this preference in your local profile. Codex receives the
latest saved guidelines when it creates or revises an Ashtray draft. Clear
the field and select **Save** to remove the guidelines.

## Create a draft

Start Ashtray chats from a project folder.

1. Install the Ashtray command-line tool.
2. Select the plus button beside the
   [project folder](conversations.md#project-folders).
3. Select **Ashtray draft** with the **Chat type** toggle in the chat header.
4. Describe the proposed changes. Select **Send message**.

Review permissions before you send a draft request. The [chat permission
modes](conversations.md#permissions) also apply to drafting.

When the chat shows **Saved to Ashtray**, the matrix appears in the center
of the window. The **Chat log** sidebar is on the right. In a narrow
window, the **Chat log** is below the matrix.

Select a layer. Select **Add**, **Modify**, or **Remove** to see that type of
change. The matrix shows a change within one system on the diagonal. It
shows a change that involves two systems in the cell for that pair.

Turn on **Show references** to see references below each connection. The
toggle starts off when you open a draft. The setting applies to all layers
and types of change in that draft.

## Resize the chat sidebar

Drag the divider between the draft and the sidebar. To use the keyboard,
focus the divider. Press **Left Arrow** or **Right Arrow** when the sidebar
is beside the draft. Press **Up Arrow** or **Down Arrow** when the sidebar
is below the draft.

The **Chat log** and **Draft discussion** share the same sidebar. Principia
keeps your selected width and height for the current app session.

## Discuss a draft

1. Open a saved draft. Select **Discuss draft** in the **Chat log** sidebar.
2. Enter a question and select **Send message**. Principia starts a separate
   chat in the draft's project. The matrix stays visible.
3. Select **Chat log** to return to the source conversation.

When you send the first question, Principia forks the conversation through
the turn that produced the latest saved draft. Codex uses that history and
the saved draft as context. **Draft discussion** shows the questions and
replies. For older revisions saved from temporary conversations, Codex uses
the saved revision, the original request, and its image attachments.
Codex uses the same context if deletion removes the revision chat and the
original draft chat remains.

In **Saved discussions**, select an earlier discussion to continue with its
saved draft version. Select **New discussion** to use the latest saved
version.

Discussions use **Read-only** access. You can ask questions while Codex
revises or implements the draft. The source chat keeps its own messages and
activity.

## Revise a draft

1. Open a draft and select the layer and type of change.
2. Select a connection or its comment icon to open its comment field.
3. Enter a comment. Repeat for each connection that you want to revise.
4. Select **Revise** at the bottom of the **Chat log** sidebar to send the
   comments to Codex together.
5. Review the new draft after it saves. Repeat these steps to make more changes.

Principia keeps connection comments in memory while the app is open. Clear a
field to remove its comment. You can send up to 65,536 characters across all
comments. Select **Revise** to send the current draft and the comments in a
fork of the original conversation. The fork uses **Read-only** access.
Follow the [revision activity](conversations.md#follow-codex-activity) in the
source **Chat log**. After the new draft saves, Principia displays it and
clears the submitted comments.

Select **Stop revision** to stop an active revision. If a revision stops or
fails, the current draft and its comments stay available. Keep the app open
if the revision completes and the save fails. Correct the save problem, then
select **Retry saving revision** to save the completed response.

## Approve a draft

1. Open the chat that contains the saved draft. Review the changes.
2. Select **Ask for Approval** or **Full Access** in **Implementation permissions**.
3. Enter any notes in **Approval comments (optional)**.
4. Select a **Telete workflow** if the project offers managed CI. Review its
   repository, configuration path, and endpoint. Select **Approve with CI**.
   Select **Implementation only** to start Codex in the chat's project
   folder. Both choices use the chat's
   [project instructions](conversations.md#set-project-instructions).

Codex uses the original request, the saved draft, and your approval comments
in a new turn in the source chat. See [Managed CI](managed-ci/README.md) to
follow the selected workflow from implementation to its CI result.

Follow the Codex turn in **Chat log**. Select **Stop response** to stop the
implementation. If Codex disconnects, select **Reconnect** and check the log.
Principia uses saved turns to recover the implementation outcome. A completed
implementation with write access ends the approval workflow. A draft whose
older implementation completed with **Read-only** can be approved again with
write access.

### Approval status

The [sidebar approval filter](conversations.md#manage-history) uses the
approval status of the current saved draft. **Unapproved** includes chats
where drafting or saving is still in progress. A saved revision starts as
**Unapproved**.

The draft becomes **Approved** when Principia records your approval from
**Implementation only** or **Approve with CI**. Principia records it before
implementation and any worktree setup. The status stays **Approved** if
setup or implementation fails, or if you stop implementation. Changes to
[CI status](managed-ci/operation.md#read-the-result) also leave the draft
**Approved**.

For older drafts, Principia uses the saved implementation turn in the draft's
chat to recover approval for that revision.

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
draft name and the ID of the conversation that produced it to derive a stable
file name. If that file already contains the same draft, Principia uses it.
A file with different content causes the save to fail.

Principia retains the current saved draft, its approval, and implementation
state in its local chat metadata. Principia records the conversation and
turn that produced each current draft. It keeps the conversation for a saved
revision so you can discuss the revision after you restart the app. Ashtray
saves revisions as separate files.

Start a new chat to make another proposal. The [delete confirmation](conversations.md#manage-history)
lists saved revision chats and draft discussion forks that will be deleted.
Deletion removes their local chat history. Saved proposal files stay in Ashtray.
