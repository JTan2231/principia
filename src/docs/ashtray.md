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

1. Install the Ashtray command-line tool.
2. Select **New chat** or start a [chat in a project folder](conversations.md#project-folders).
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

## Revise a draft

1. Open a draft and select the layer and type of change.
2. Select a cell to open its comment field. Select an empty cell to ask for a
   change that is missing.
3. Enter a comment. Repeat for each cell that you want to revise.
4. Select **Revise** at the bottom of the **Chat log** sidebar to send the
   comments to Codex together.
5. Review the new draft after it saves. Repeat these steps to make more changes.

Principia keeps cell comments in memory while the app is open. Clear a field to
remove its comment. Selecting **Revise** sends the current draft and the comments
in a fork of the original conversation. The fork uses **Read-only** access.
The source chat shows the revision status. After the new draft saves, Principia
displays it and clears the submitted comments.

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
   To start Codex without managed CI, select **Implementation only**.

Codex uses the original request, the saved draft, and your approval comments
in a new turn in the source chat. With managed CI, Principia creates a Telete
development worktree and starts the turn there. Codex must commit the changes
and leave the worktree clean. Principia reads the exact commit and submits
it to the selected workflow. With **Implementation only**, Codex works
in the chat's project folder and follows the repository's instructions.

Follow the Codex turn in **Chat log**. Select **Stop response** to stop the
implementation. If Codex disconnects, select **Reconnect** and check the log.
Principia uses saved turns to recover the implementation outcome. A completed
implementation with write access ends the approval workflow. A draft whose
older implementation completed with **Read-only** can be approved again with
write access.

## Observe and continue managed CI

Read **CI status** below the draft title. Expand **Job details and actions**
to see the worktree, configuration, job IDs, submitted commit, and available
result and release commits. Open an earlier approval to see its results.
The chat list marks jobs that need attention.

CI starts after a completed implementation. The draft shows when work is
waiting for submission, when a repository skips CI, and when there is a
recorded result. A successful job confirms the selected endpoint. An
individual check ends at the configured CI checks. Principia's installation
workflow installs the checked build. A shared deployment follows the release
through its configured deployment step.

Principia keeps the last observed result in its profile. Select **Refresh
status** to try again when live status is unavailable. Restore access to the
repository or external volume if Telete reports it is missing. If Telete has
pruned the job, the recorded result stays in the draft.

Use the action shown with the recorded job. Follow the repository's repair
procedure to create a committed repair based on the result ref. Enter its
full commit SHA and select **Accept committed repair**. Select **Recover
job** for a blocked execution with retained terminal evidence. Select
**Authorize merge** to allow a waiting integration. Select **Retry shared
release** to queue another attempt of a failed shared release. Select
**Request cancellation** to cancel at a safe boundary. Confirm the action
in the draft.

Keep the development worktree until the project can retain the result.
Where the project enables cleanup, Principia checks that the worktree is
clean and that the primary checkout retains its changes before removal.

## Configure managed CI for a project

Add the repository as a project folder and start the draft in that project.
Principia uses a root `telete.json` as the default workflow. Add
`principia-ci.json` at the Git worktree root to list named workflows.

```json
{
  "scopes": {
    "check": {
      "label": "Check and build",
      "config": "ci/check-only.json",
      "endpoint": "check"
    }
  }
}
```

Set each scope's `endpoint` to `check`, `installation`, or `deployment`.
Use a repository-relative `config` path. Telete resolves `repo` and `state`
from the configuration file's directory. The selected config must point to
the same Git repository. The optional `worktreeParent` selects an existing
directory for development worktrees. It defaults to the repository's parent.
Set `cleanup` to `true` to enable removal after success when Git confirms
the primary checkout retains the changes.

Set optional repository-relative `preflight` and `prepare` paths to executable
scripts in the project. Approving the workflow authorizes these scripts and
the configured CI commands. Use `preflight` for prerequisites such as a
mounted volume. Principia runs it before worktree creation and passes the
scope ID, selected config path, and worktree parent.

Use `prepare` to apply repository rules to the exact committed revision.
Principia runs it from the selected repository and passes the scope ID, full
commit SHA, development worktree path, selected config path, and the base
commit SHA in that order.
Write one JSON object to standard output. Return `{"skip":"reason"}` when
the committed changes do not require CI. Return `{"config":{...}}` with an
effective Telete config, or return its path as the value of `config`. Inline
config paths resolve from the selected config's directory. A returned config
file retains its own relative path base. Add an optional `env` object for
worker environment settings. Set any required command settings in that
command’s Telete `env` object so they apply when a worker is already
running. Send diagnostics to standard error.

See [Operate Principia CI](../../ci/docs/operation.md) for this repository's
workflows and recovery procedures.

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

Principia retains the current saved draft and implementation state in its
local chat metadata. Ashtray saves revisions as separate files. Start a new
chat to make another proposal. When you delete a chat, its saved draft files
stay in Ashtray.
