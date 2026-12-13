# Ashtray

An Ashtray draft describes proposed changes by system pair, layer, and type
of change. Approve a saved draft to start implementation in its source chat.

An Ashtray observation records current connections between systems. Open a
saved observation to see a diagram for each layer and discuss the connections.

Codex generates drafts and observations. Principia saves them directly
with the built-in [Ashtray app](../../apps/ashtray/README.md). Each project
has a [separate store](../../apps/ashtray/docs/storage.md#store-locations)
in the Principia profile. See [Ashtray MCP access](../../apps/ashtray/docs/mcp.md#use-ashtray-in-principia)
for the tools available in each chat.

You can [attach images and videos](conversations.md#attach-images-and-videos)
to draft requests, observation requests, and discussion messages. Open the
**Chat log** to play a video from the request. Discussions, revisions and
approved implementations keep the original attachment format. Keep each
selected video available at its original path.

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

1. Select **New tab**, then **Draft**.
2. Select the [project folder](conversations.md#project-folders).
3. Describe the proposed changes. Select **Send message**.

Review permissions before you send a draft request. The [chat permission
modes](conversations.md#permissions) also apply to drafting.

Each saved draft first opens in **Matrix** mode. Select **Slides** or **Matrix**
beside **Show references** to switch views. The selected layer stays active.

Turn on **Show references** to see references below each change. The switch
starts off when you open a draft. The setting applies to both views, all
layers, and all change types.

When you return to an [open tab](conversations.md#use-workspace-tabs),
Principia restores the view, layer, change type for each layer, and
**Show references** setting. It keeps the same slide or matrix rows and
columns. It also keeps your scroll position in the slide and each visible
cell, the open comment, and expanded CI details for available runs.
A replacement draft opens with the initial settings.

The **Chat log** sidebar is to the right of the draft. In a narrow window,
the sidebar is below the draft.

### Read the matrix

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

### Read the slides

Select **Slides** to open the first slide of the selected layer. Each slide
shows one system pair. The heading shows the saved names in matrix order,
**row → column**. Ashtray stores each pair in alphabetical order. A change
within one system shows the same name on both sides of the arrow.

Each slide lists the next available change of each type in a vertical stack.
Principia shows each change once, in ascending ID order for its type.
For example, a pair with three additions, one modification, and two
deletions has three slides.

| Slide | Add | Modify | Delete |
| --- | --- | --- | --- |
| 1 | First addition | First modification | First deletion |
| 2 | Second addition | — | Second deletion |
| 3 | Third addition | — | — |

Press **Right Arrow** or select **Next slide** to move forward.
Press **Left Arrow** or select **Previous slide** to go back.
The arrow keys work as soon as you select **Slides**.

Scroll down over the slide to move forward. Scroll up to go back.
Scroll through long changes, references, or comments first. At the end
of the content, continue to scroll in the same direction to change slides.

Slides follow matrix row and column order within each layer. As you move
between layers, the selected layer tab changes automatically. Navigation
follows the tabs in alphabetical order and skips empty layers. Select a
layer tab to open its first slide. If the draft has systems and the layer
is empty, the panel shows **No changes**.

## Resize the chat sidebar

Drag the divider between the main pane and the sidebar. To use the keyboard,
focus the divider. Press **Left Arrow** or **Right Arrow** when the sidebar
is beside the main pane. Press **Up Arrow** or **Down Arrow** when the sidebar
is below the main pane.

The **Chat log** and the discussion panel share the sidebar. Principia keeps
your selected width and height for the current app session.

Each draft and observation tab keeps the panel and discussion you selected.
The **Chat log** and each saved discussion keep separate
[reading positions](conversations.md#use-workspace-tabs).

## Discuss a draft

1. Open a saved draft. Select **Discuss draft** in the **Chat log** sidebar.
2. Enter a question and select **Send message**. Principia starts a separate
   chat in the draft's project. The draft stays visible.
3. Select **Chat log** to return to the source conversation.

When you send the first question, Principia forks the conversation through
the turn that produced the latest saved draft. Codex uses that history and
the saved draft as context. **Draft discussion** shows the questions and
replies. For older revisions saved from temporary conversations, Codex uses
the saved revision, the original request and its attachments.
Codex uses the same context if deletion removes the revision chat and the
original draft chat remains.

In **Saved discussions**, select an earlier discussion to continue with its
saved draft version. Select **New discussion** to use the latest saved
version.

Discussions use **Read-only** access. You can ask questions while Codex
revises or implements the draft. The source chat keeps its own messages and
activity.

## Comment on a draft

1. Open a draft. Find the change in **Matrix** or **Slides**.
2. Select a connection or its comment icon to open its comment field.
3. Enter a comment. Repeat for each change that needs a comment.

Each comment stays with its change when you move between slides or switch
views. Principia keeps comments in memory while the app is open. Clear a
field to remove its comment. You can send up to 65,536 characters across all
connection comments.

[Approve the draft](#approve-a-draft) to use your comments during
implementation. To review an updated draft first, [revise the draft](#revise-a-draft).

## Revise a draft

1. [Add comments](#comment-on-a-draft) to the changes that you want to revise.
2. Select **Revise** at the bottom of the **Chat log** sidebar.
3. Review the new draft after it saves. Repeat these steps to make more changes.

Principia sends the current draft and the comments to Codex in a fork of
the original conversation. The fork uses **Read-only** access.
Follow the [revision activity](conversations.md#follow-codex-activity) in the
source **Chat log**. The current draft keeps its approval and comments until
the replacement saves.

| Starting state | Event | Result | Next action |
| --- | --- | --- | --- |
| Ready for review | You select **Revise**. | Principia sends the request. | Follow the activity in **Chat log**. |
| Sending | Codex starts the turn. | The revision is running. | Wait for the response or select **Stop revision**. |
| Sending | You stop before Principia requests the turn. | The revision is interrupted. | Review the comments and select **Revise** to try again. |
| Sending or running | You stop after Principia requests the turn. | Principia requests an interruption. | Wait for Codex to finish the turn. |
| Stopping | The turn ends. | The revision is interrupted. | Review the comments and select **Revise** to try again. |
| Stopping | The stop request fails. | The revision returns to running. | Select **Stop revision** to try again. |
| Sending or running | Codex completes the response. | Principia saves the replacement. | Wait for the save to finish, including after a Codex disconnect. |
| Saving | The save fails and Principia offers a retry. | Principia keeps the response and its fork available for this session. | Keep the app open. Correct the save problem and select **Retry saving revision**. |
| Retry available | You select **Retry saving revision**. | Principia saves the same response from the same fork. | Wait for the save to finish. |
| Retry available | You approve the current saved draft. | Principia discards the pending revision and starts implementation of the approved draft. | Follow implementation in **Chat log**. |
| Revising or saving | The turn fails, the output is invalid, or the source draft has changed. | Principia discards the attempt. | Review the current draft and submit a new revision. |
| Saving | Principia records the replacement and its source turn. | The tab shows **Awaiting approval**. Principia clears the submitted comments and keeps the fork for discussion. | Review the replacement before approving it. |

## Approve a draft

1. Open the chat that contains the saved draft. Review the changes.
2. Select **Ask for Approval** or **Full Access** in **Implementation permissions**.
3. Enter any notes in **Approval comments (optional)**.
4. Select a **Telete workflow** if the project offers managed CI. Review its
   repository, configuration path, and endpoint. Select **Approve with CI**.
   Select **Implementation only** to start Codex in the chat's project
   folder.

Both choices send the original request, the saved draft, your
[connection comments](#comment-on-a-draft), and your approval comments to
Codex. The new turn uses the source chat's
[project instructions](conversations.md#set-project-instructions).

Codex applies each connection comment to its change during implementation.
The saved draft stays the same.

See [Managed CI](managed-ci/README.md) to follow the selected workflow from
implementation to its CI result.

Follow the Codex turn in **Chat log**. Select **Stop response** to stop the
implementation. If Codex disconnects, select **Reconnect** and check the log.
Principia uses saved turns to recover the implementation outcome.

### Approval status

The [Chat history approval filter](conversations.md#manage-history) uses the
approval status of the current saved draft. **Unapproved** includes chats
where the initial draft is still in progress.

| Starting state | Event | Result | Next action |
| --- | --- | --- | --- |
| Drafting | Principia saves the first draft. | The draft is **Unapproved**. | Review the saved draft. |
| Ready for review | You select **Implementation only** or **Approve with CI**. | Principia records approval for this draft before worktree setup or implementation. | Follow the attempt in **Chat log**. |
| Approved | Setup fails, or implementation fails or stops. | Approval stays **Approved**. For a failed implementation, the tab can show **Implementation failed**. | Read the error. Revise the draft or start another implementation attempt. |
| Approved | Implementation completes with write access. | Review closes for this draft. | Read the implementation summary. For managed CI, follow the selected workflow. |
| Approved | An older implementation completed with **Read-only** access. | The draft is available for review again. | Choose write access to implement it. |
| Approved | The CI result changes. | Approval stays **Approved**. | Read the [CI result](managed-ci/operation.md#read-the-result). |

Principia checks the approved draft name against the current saved draft.
For older records that omit the approval field, Principia uses the original
request and a matching implementation turn to recover approval.

### Read the status in Open tabs

Each draft tab shows the status of its current saved draft during revision.
Principia reads the matching live implementation turn when available. It
uses saved turn history when the live turn is unavailable. Point to the tab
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

The tab uses the CI run for the same chat and implementation attempt. While
CI waits for implementation, the tab shows the turn status. If CI skips a
run after an implementation problem, the tab keeps the alert and adds
**CI skipped**. After implementation completes, the tab shows **Checking CI
status** during lookup or **CI status unavailable** if the lookup fails.

## Recover a draft save

Correct the reported [file or permission error](../../apps/ashtray/docs/storage.md#resolve-a-save-conflict).
Select **Retry saving draft**. Principia saves the completed Codex response
without another drafting turn.

If Codex returns an invalid draft, send a new draft request. A failed save
with **Retry saving draft** available must be resolved before the chat can
accept another message.

## Stored drafts

Principia records the project ID when it starts a draft or observation.
It uses the same store when it retries a save or resumes a save after a
restart. For older chats that omit the project ID, Principia reads the
project assignment from Codex. Chats without a project use the
**Profile workspace** store.

Ashtray saves `<draft-name>.json` in the [project store](../../apps/ashtray/docs/storage.md#find-a-principia-store).
Principia uses the draft name and the ID of the conversation that produced
it to derive a stable file name. Principia reuses a file when its bytes
match the expected JSON. Different content, including different spacing,
causes a [save conflict](../../apps/ashtray/docs/storage.md#resolve-a-save-conflict).

Principia retains the current saved draft, its approval, and implementation
state in its local chat metadata. Principia records the conversation and
turn that produced each current draft. It keeps the conversation for a saved
revision so you can discuss the revision after you restart the app. Ashtray
saves each revision as a separate file in the source draft's store.

Start a new chat to make another proposal. The [delete confirmation](conversations.md#manage-history)
lists saved revision chats and draft discussion forks that will be deleted.
Deletion removes their local chat history. Saved proposal files stay in Ashtray.

## Create an observation

1. Select **New tab**, then **Observation**.
2. Select the [project folder](conversations.md#project-folders).
3. Describe the connections to record. For example, enter “Record how
   checkout and inventory exchange stock information.” Select **Send message**.

Codex uses **Read-only** access to record the connections. It describes each
connection on one line and groups related connections into named layers.

When the chat shows **Saved to Ashtray**, select a layer tab to see its
Mermaid diagram. Principia lists the layers in alphabetical order. It opens
the first layer that has connections.

Each box shows one system. A line connects two systems. A loop shows a
connection within one system. A box without a line or loop shows a system
that has no connections in this layer.

Read the connection IDs on each line or loop. For example, a line with
`c2, c5` has two connections. Find each ID in the list below the diagram
to read the system pair and the full description. The list follows ID order.

Mermaid supports up to 500 lines and loops in total and 50,000 characters
of generated diagram code per layer. If Principia cannot display the diagram,
you can still read the system names and the full connection list.

Scroll horizontally or vertically to see a large diagram. The **Chat log**
stays visible beside or below the diagram. Use the
[sidebar divider](#resize-the-chat-sidebar) to adjust the layout.

When you return to the tab, Principia restores the selected layer and
the horizontal and vertical scroll positions of the layer.

## Discuss an observation

1. Open a saved observation. In the **Chat log** sidebar, select
   **Discuss observation**.
2. Enter a question and select **Send message**. The diagram stays visible
   beside **Observation discussion**.
3. Select **Chat log** to return to the source conversation.

Principia forks a separate **Read-only** chat through the turn that
produced the saved observation. Codex uses that history and the complete
saved observation as context. In **Saved discussions**, select a discussion
to continue it or select **New discussion** to start another fork.

## Recover an observation save

Correct the save error. Select **Retry saving observation** to save the
completed Codex response. Principia reuses any layer file that already
contains the expected JSON bytes. If a file with different content uses a matrix
name, make that name available before you retry.

If Codex returns an invalid observation, send a new request.

## Stored observations

Ashtray saves one matrix per layer at `observations/<matrix-name>.json`
in the [project store](../../apps/ashtray/docs/storage.md#find-a-principia-store).
Principia derives stable matrix names from the source chat and layer.
Principia shows the observation as saved after it writes all layer files
and the local chat record.

The local record groups the matrices and identifies the chat and turn that
produced them. Start a new chat to record another observation. If you
delete the source chat and its discussion forks, Principia removes their
local records. The matrix files stay in Ashtray. See the
[delete confirmation](conversations.md#manage-history) to review the forks
before deletion.
