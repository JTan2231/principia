# Conversations

A turn starts with a user message and contains the related Codex response
and activity. Codex stores chat history. Principia uses the term *chat* for
a Codex thread in the interface.

## Use workspace tabs

Select **New tab** or open Principia. Select one of the four buttons.

| Tab type | Action |
| --- | --- |
| [Framebook](framebook.md) | Arrange screens and annotate frames. |
| **Chat** | Ask Codex a question or request work. |
| [Draft](ashtray.md#create-a-draft) | Propose changes for a project. |
| [Observation](ashtray.md#create-an-observation) | Map existing connections in a project. |

The sidebar lists the open tabs for this window. Enter a type or part of a
title in the search field. Select a result to switch tabs. **Chat history**
and **Active jobs** open their pages directly.

Each open tab keeps your place in this window. Select a tab or open the
same chat from **Chat history** or a link to return to it. When you close
the active tab, Principia also restores your place in the tab it selects.

Each composer keeps its text, attachments, settings, project, text selection,
caret, and scroll position. The first message opens the new thread in the
same tab.

Scroll up to read earlier messages. Principia keeps the same message in
view and remembers which activity groups you expanded. It loads earlier
messages again if necessary. If a message is unavailable, Principia shows
the nearest available position.

Select **Jump to latest** to follow new messages. If you leave a chat
while it follows new messages, it shows the latest reply when you return.
The [Ashtray chat sidebar](ashtray.md#resize-the-chat-sidebar) keeps a
separate position for each conversation.

**Active jobs** returns to the same job. If the job has finished, Principia
shows the nearest available position.

A chat tab shows a yellow gear while Principia sends a message or Codex
works on a response. The gear stays visible when you select a different
tab. Point to the chat tab to read **Working**. A screen reader includes
**Working** with the tab name.

Select the close button beside a tab title to close the page. Closing a
tab or its window clears the tab's position. A running turn continues.
Open the saved chat again from [Chat history](#manage-history) to see the
latest messages.
When you close the active tab, Principia selects the next tab in the list,
or the preceding tab if you closed the last entry. When you close the last tab,
Principia shows the four buttons again.

## Start a chat

1. Select **New tab**, then **Chat**.
2. Select the **Codex** status row in the sidebar to open **Codex and device**.
   Select the [execution device](devices.md#select-a-filesystem) in **Work on**.
   Close the dialog.
3. Keep the current [project](#project-folders), select another project, or
   select **Profile workspace** for a chat without a project.
4. Select the **Model settings** gear. Set **Model**, **Reasoning effort**,
   **Speed**, and [**Permissions**](#permissions). Close the dialog.
5. Enter a message. Select **Send message**.

Press **Enter** to send the message from the text field. Press **Shift+Enter**
to start a new line.

Changes in **Model settings** take effect when you select a value.
Principia saves the settings of a new composer as defaults. The tab button
you select determines the initial **Chat type**.

**Speed** starts at **Normal**. You can also select **Fast** or **Ultra**
when your model and workspace support them. If you change models, Principia
keeps the selected speed when available. Otherwise, it selects **Normal**.

A saved chat keeps its chat type and uses its own model, reasoning effort,
speed, and permissions. Changes to a saved chat's settings apply when you send a
message.

Each chat can have one response in progress. You can open or send a message in
another chat while Codex responds. Select **Stop response** in the chat that
you want to stop. See [Turn delivery](#turn-delivery) for the effect of Stop
at each stage.

## Automatic chat names

When Codex accepts the first message in a new **Chat**, Principia makes
one extra model request for a title. This request uses your ChatGPT plan.
The response to your message can continue while Principia names the chat.

Principia sends up to 2,000 characters of your first message, including
pasted text. It sends only the text. The title can contain up to 36
characters on one line. Principia asks for fewer than five words when
possible, in the language of your message.

The tab and **Chat history** show the message preview until Codex saves
the title. If naming fails, Principia keeps the preview. You can still
search the preview after the title changes.

For a message with attachments and no text, Principia uses the first
filename as the initial preview. Existing chats, branches, and Ashtray chats keep
their usual names.

## Copy a chat file path

Select **Copy chat file path** beside the chat title. The button appears
when Codex supplies a file path for the open chat. Principia copies the
full path to the clipboard as plain text and shows **Copied**. If the
copy fails, select the button again.

## Copy a message or a code block

Select **Copy message** on a user message, Codex reply, or Codex update
that has text. This action is available in **Chat**, the Ashtray
**Chat log**, **Draft discussion**, and **Observation discussion**.

The clipboard contains the message as plain text. It keeps the original
Markdown, including links, code fences, and line breaks.

Select **Copy code** on a code block. The clipboard contains the code as
plain text and keeps its indentation and line breaks.

Both actions support text without null characters. Principia confirms the
copy. If the copy fails, select the same button again.

## Attach images and videos

1. Select a model that supports image input.
2. Select **Attach files**. Choose one or more images or videos. You can
   also drop files on the composer or paste files or a screenshot.
3. Wait for preparation to finish. Review the attachments in order.
   Select the play button to watch a video. Select **View frames** to
   see the exact image that Codex will receive for that video.
4. Select the remove button beside each file that you want to omit.
5. Add a question if necessary. Select **Send message**.

For each video, Principia samples up to nine frames at equal intervals.
It puts the frames in time order on one JPEG contact sheet. Each frame
has a timestamp. Codex receives this sheet. The original video and its
audio stay on your Mac. To show a brief event that falls between samples,
attach a shorter clip or a screenshot.

| Item | Supported formats and limits |
| --- | --- |
| Images | PNG, JPEG, WebP, and GIF. Each image can have up to 32 million pixels. |
| Videos | MP4, MOV, M4V, and WebM files that the macOS webview can play and seek through. |
| Message | Up to 16 files and 100 MiB of video in total. Each video counts as one file. |
| Model input | Up to 12 MiB of encoded images and contact sheets in total. Each sheet counts as one image. |

If preparation fails, your previous draft stays in the composer. Choose
fewer files, resize an image, or trim a video. If the player cannot decode
a video, export it as an MP4 with H.264 video and attach it again.

### Play a saved video

Open the chat in **Chat history**. Select the play button on the video.
Use the player controls to pause, seek, adjust the volume, or enter full
screen. Select **Close** to return to the chat.

Principia keeps a private copy of each video, its poster, and its
contact sheet in the application data directory. Branches can share the
copy. Principia deletes the copy when you remove the last draft or saved
message that uses it. The source file stays at its original location.

If the local copy is unavailable, select **View frames** to see the saved
contact sheet. Attach the source file again to restore playback in a new
message.

### Receive images

To receive a generated image, ask Codex to create one. For example, enter
“Create an image of a red bicycle.” Open the activity group to see generation
progress, the image, or the reason generation failed. See
[Follow Codex activity](#follow-codex-activity).

Select an image to open a larger view. Principia can display an image file
up to 20 MiB and 32 million pixels. Open the chat in **Chat history** to see
its images again. An Ashtray chat shows images in its **Chat log**. If an
image is unavailable, attach a local copy or ask Codex to create it again.

## Follow Codex activity

Principia groups consecutive Codex activities in each turn. Each group
starts closed. Its label shows the latest activity in the group. User
messages, Codex updates, and Codex replies stay visible in the conversation.

Select the label to show the activities in order. Each entry shows its state
and the details available from Codex. Activities can include reasoning
summaries, plan updates, commands, file changes, searches, tool calls,
delegated work, and image generation. Select the label again to close the
group.

Activity groups appear in regular chats, the Ashtray **Chat log**,
**Draft discussion**, and **Observation discussion**. Use the approval
prompt to respond to an approval request.

Open a saved chat to read the activity that Codex kept with its turns. The
latest Ashtray revision activity stays in its **Chat log** for the current
app session.

## Resize the navigation sidebar

In a narrow window, select **Toggle sidebar** to open the sidebar.

Drag the right edge of the sidebar. To use the keyboard, focus the divider
and press **Left Arrow** or **Right Arrow**.

Principia keeps your selected width for the current app session.

## Project folders

1. Select **New tab**. Principia selects the current chat’s project if it has one.
2. Select the **Project** value to advance to the next option. Select the
   down arrow to open the list and choose a specific folder. To add a
   project, select **Add folder** and choose an existing local folder.
3. Select **Chat**, **Draft**, or **Observation**. Use **Chat type** to
   change the selection before you send the first message.

Both buttons return to the first option after the last one. Use the arrow
keys in an open list. Press **Escape** to close the list.

Drafts and observations require a project. If you select **Profile
workspace**, the composer keeps the type and waits for a project. You can
change the project or type and keep your text and attachments.

Follow the Ashtray guide to [create a draft](ashtray.md#create-a-draft) or
[create an observation](ashtray.md#create-an-observation).

Codex stores the project and uses its folder as the chat's working directory.
The chat header shows the project folder. A chat keeps that project when you
reopen it or branch it. Make an unavailable folder accessible again before
you retry the message.

A chat without a project uses the [profile workspace](runtime.md#profile).
Use **Project configuration** to edit
[Telete settings](managed-ci/configuration.md#edit-a-telete-configuration)
or [Ashtray guidelines](ashtray.md#set-drafting-guidelines) for the selected
project.

### Set project instructions

1. Select the project in a new tab. Select **Project instructions**.
2. Enter up to 32 KiB of UTF-8 Markdown in **AGENTS.md**.
3. Select **Use Principia’s AGENTS.md** to replace automatic checkout
   instructions. Clear the checkbox to use checkout instructions and keep
   the saved Markdown for later use.
4. Select **Save**.

By default, Codex uses its normal checkout instruction discovery. Enable
the override with an empty field to skip those instructions. Codex
continues to use its home instructions and the chat's working directory.

Principia keeps each project's `AGENTS.md` in private application data,
outside the checkout. With the override enabled, Principia sends the saved
Markdown to Codex as instructions for the project. The chat's permissions
govern file access.

The saved choice applies to the next turn in the project, including in an
existing chat. Earlier turns stay in history. Start a new chat to work with
the new instructions and a fresh conversation. The project choice also
applies to Ashtray drafts, observations, revisions, discussions, and
implementation. An implementation in a managed worktree uses the source
project's choice.

If the editor cannot load the saved instructions, select **Try again**.
If Codex cannot reload a chat, send the message again.

## Permissions

Select **Model settings** in the chat header. Use **Permissions** to set
the access for the next turn.
Principia saves the selected mode with the chat when you send the message.

| Mode | Access |
| --- | --- |
| **Read-only** | Codex can read files. The sandbox blocks tool writes and network access. |
| **Ask for Approval** | Codex can write in the workspace. It can request approval for commands, file changes, network access, and terminal input. |
| **Full Access** | Codex runs without a Codex sandbox or approval prompts. |

When an approval request appears, review the action. Select **Approve once**
or **Decline**. A request can come from a delegated agent or another chat.

## Manage history

1. Select **Chat history** below **New tab**.
2. Enter text to search chat titles and previews. Select **Regex** to use a
   regular expression. Correct the expression if the field shows a pattern error.
3. Choose a project filter. **Any** includes all chats. **Only** shows chats
   from the project you select. **All** shows chats that belong to a project.
4. Choose a chat type to narrow the results. For **Ashtray draft**, you can
   also filter by [approval status](ashtray.md#approval-status).
5. Select a result to open its tab. Select **Load more chats** to see older
   matches.

Text search ignores letter case. Principia applies the search and filters
together. The project filter starts at **Any**. The chat type and approval
filters start at **All**. Codex retains archived chats in the profile.

To find text in saved messages, drafts, or agent activity, ask Codex to
[search saved records](../../tools/search/docs/search.md#search-with-codex).

Select **Rename chat** in the header's **Chat actions** menu to change the
name of the open chat. Your name takes priority over an automatic title.

1. Select **Delete chat** beside a saved chat in **Chat history**. For the open
   chat, you can also select **Delete chat** in **Chat actions**.
2. Review the selected chat and its forks in the confirmation. The list
   includes forks of forks, archived forks, and forks hidden from **Chat history**.
3. Select **Delete chat and forks** to delete the listed chats. Select
   **Delete chat** when the selected chat has no forks.

Deletion removes each confirmed chat, its messages, and its subagent chats
from local history. Principia closes the tabs for the deleted chats.

Review the new list if the forks change before deletion. If deletion stops
partway, check which chats Principia deleted and why it stopped. Review the
remaining chats before you try again. Codex can stop deletion when another
chat still uses the history.

Use [ChatGPT data controls](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt)
for service-side settings. See the retention rules for
[stored drafts](ashtray.md#stored-drafts) and
[stored observations](ashtray.md#stored-observations).

## Branch a chat or remove turns

Select **Edit message in a new chat** on a user message to change it.
Select **Regenerate reply in a new chat** to send it again. Both
actions create a branch that starts with the history before the selected
turn. The original chat stays in history. The first turn in the branch uses
**Read-only**.

When you edit a message, the new chat uses the **Model**, **Reasoning effort**,
and **Speed** that the original chat used for its first message. For older
chats without a record of those settings, Principia uses the latest saved
value for each setting. Codex supplies a default for each missing value.

Select **Remove this turn and later turns**, then **Remove turns**, to
delete the selected turn and every later turn. Codex supports this action
for chats with paginated history. These turn actions apply to regular chats.

## Turn delivery

| When you select **Stop response** | What Principia does |
| --- | --- |
| Principia is preparing the chat. | Principia cancels the turn before it sends `turn/start`. |
| Principia has sent `turn/start` and is waiting for the turn ID. | Principia remembers your request. If the turn is still active when Codex supplies its ID, Principia sends `turn/interrupt`. |
| Codex is working on the response. | Principia sends `turn/interrupt` for the active turn and waits for Codex to report the outcome. |

## Recover a message

1. [Reconnect Codex](runtime.md#recovery) if it goes offline. For an uncertain
   turn with a known chat, Principia searches that chat's saved history for
   the turn ID or the original message's client ID.
2. Check the result in the chat. If Codex recorded a final outcome, Principia
   shows it. If delivery is still uncertain, check **Chat history** before
   you send the message again.
3. Select **Move draft to a new chat** if the original chat cannot load.
   The new composer keeps the message text, attachments, and chat settings.
