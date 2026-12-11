# Ashtray

An Ashtray draft describes proposed changes by system pair, layer, and type
of change. Approve a saved draft to start implementation in its source chat.

An Ashtray observation records current connections between systems. Open a
saved observation to read its matrices and discuss them.

Codex generates drafts and observations. Principia saves them through the
Ashtray command-line tool. Put the `ashtray` executable in a directory on
the app's process path, in `~/.local/bin`, or in `~/.cargo/bin`.

## Set drafting guidelines

1. Select the [project in a new tab](conversations.md#project-folders).
2. Select **Project configuration**, then select **Ashtray guidelines**.
3. Enter up to 65,536 characters. For example, enter “Use the technical and
   product layers.”
4. Select **Save**.

Each project starts with an empty field. Principia keeps the saved text in
private application data for that project. The tab works with any project
folder, including a folder without Git or a Telete configuration.

Codex uses the project's latest saved guidelines to create or revise a
draft or to create an observation. Clear the field and select **Save** to
remove that project's guidelines. Close the dialog to discard unsaved
guidelines edits.

## Create a draft

1. Select **New tab**. Choose the
   [project folder](conversations.md#project-folders).
2. Select **Ashtray draft** with the **Chat type** toggle in the chat header.
3. Describe the proposed changes. Select **Send message**.

Review permissions before you send a draft request. The [chat permission
modes](conversations.md#permissions) also apply to drafting.

After the draft saves, the matrix appears below the chat header. The
navigation buttons, change type tabs, layer tabs, and **Show references**
are below the matrix.

The **Chat log** sidebar is to the right of the draft. In a narrow window,
the sidebar is below the draft.

Select a layer. Select **Add**, **Modify**, or **Remove** to see that type of
change. The matrix includes only system rows and data columns that have
changes in this selection.

If the draft has systems and this selection has no changes, the panel
shows **No changes**.

The matrix shows each change where the row and column for its system pair
meet. A change within one system uses the same system name for the row and
column.

The matrix shows up to three system rows and three data columns at a time.
The **Systems** column identifies each visible row. Use the left and right
buttons to move one column if the matrix has more than three data columns.
If the matrix has more than three system rows, use the up and down buttons
to move one row. Scroll up or down over the matrix to move through its rows.

Scroll inside a cell to read a long change or its references. When you reach
the edge of the cell's content, continue to scroll in the same direction to
see more rows if they are available.

Turn on **Show references** to see references below each connection. The
toggle starts off when you open a draft. The setting applies to all layers
and types of change in that draft.

## Resize the chat sidebar

Drag the divider between the matrix and the sidebar. To use the keyboard,
focus the divider. Press **Left Arrow** or **Right Arrow** when the sidebar
is beside the matrix. Press **Up Arrow** or **Down Arrow** when the sidebar
is below the matrix.

The **Chat log** and the discussion panel share the sidebar. Principia keeps
your selected width and height for the current app session.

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

The [Chat history approval filter](conversations.md#manage-history) uses the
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

### Read the status in Open tabs

Each draft tab shows the status of its current revision. Point to the tab
to read the status. A screen reader includes the status with the tab name.

| Icon | Status |
| --- | --- |
| Yellow pencil | Principia is drafting or saving the proposal. |
| Clock | The saved draft awaits approval. |
| Shield with a check | Principia recorded the approval. |
| Yellow gear | Codex is implementing the draft. |
| Green check | The implementation-only turn completed with write access. |
| Yellow branch | The Telete workflow is in progress. |
| Red alert | The draft, implementation, or CI run needs attention. Open the tab for details. |
| Green circled check | The selected Telete endpoint succeeded. For a shared release, both the job and the release succeeded. |
| Stop | CI was skipped or cancelled. |

## Recover a draft save

If Principia cannot find Ashtray, install it. Select **Retry saving draft**.
Use the same action after you correct other save failures. It saves the
completed Codex response without another drafting turn.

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

## Create an observation

1. Select **New tab**. Choose the
   [project folder](conversations.md#project-folders).
2. Select **Ashtray observation** with the **Chat type** toggle in the chat
   header.
3. Describe the connections to record. For example, enter “Record how
   checkout and inventory exchange stock information.” Select **Send message**.

Codex uses **Read-only** access to record the connections. It describes each
connection on one line and groups related connections into named layers.

When the chat shows **Saved to Ashtray**, select a layer to see its matrix.
Read connections within one system on the diagonal. Read connections
between two systems in the cell for that pair. The **Chat log** stays
visible beside or below the matrix. Use the
[sidebar divider](#resize-the-chat-sidebar) to adjust the layout.

## Discuss an observation

1. Open a saved observation. In the **Chat log** sidebar, select
   **Discuss observation**.
2. Enter a question and select **Send message**. The matrix stays visible
   beside **Observation discussion**.
3. Select **Chat log** to return to the source conversation.

Principia forks a separate **Read-only** chat through the turn that
produced the saved observation. Codex uses that history and the complete
saved observation as context. In **Saved discussions**, select a discussion
to continue it or select **New discussion** to start another fork.

## Recover an observation save

Correct the save error. Select **Retry saving observation** to save the
completed Codex response. Principia reuses any layer file that already
contains the expected data. If a file with different content uses a matrix
name, make that name available before you retry.

If Codex returns an invalid observation, send a new request.

## Stored observations

Ashtray stores one matrix per layer at
`~/.ashtray/observations/<matrix-name>.json`. Principia derives stable
matrix names from the source chat and layer. Principia shows the observation
as saved after it writes all layer files and the local chat record.

The local record groups the matrices and identifies the chat and turn that
produced them. Start a new chat to record another observation. If you
delete the source chat and its discussion forks, Principia removes their
local records. The matrix files stay in Ashtray. See the
[delete confirmation](conversations.md#manage-history) to review the forks
before deletion.
