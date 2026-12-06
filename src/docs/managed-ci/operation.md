# Operate managed CI in Principia

## Follow the implementation

Select **Approve with CI** when you [approve a draft](../ashtray.md#approve-a-draft).
Principia creates a development worktree through Telete and starts Codex
there. Codex commits the changes and leaves the worktree clean and in place
for Principia.

When the implementation completes, Principia checks that the worktree is clean
and that `HEAD` descends from the worktree's starting commit. Principia runs
the project's preparation hook, if it has one. It submits the exact commit to
Telete with a reference that identifies the approval. Principia shows
**CI skipped** for an incomplete implementation, an unchanged starting
commit, or a skip reason from the preparation hook.

## View active and queued jobs

1. Select **Telete** in the sidebar to open the read-only dashboard.
2. Check **Active** and **Queued** for the repository, ID, and phase of each
   job.
3. Select a linked job to open its source chat. You can open the chat even if
   the history filters hide it.

Select **Chat** to return to the last chat or composer.

The dashboard reads queues from configured project workflows and earlier
managed CI submissions. It refreshes automatically while it is open.

**Chat unavailable** identifies a job whose source chat is unavailable.
For example, a job can continue after you delete its source chat.

**Queue unavailable** identifies a queue status error. Read the error and
restore access to the repository or queue volume if necessary.

## Read the result

1. Read **CI status** below the draft title.
2. Expand **Job details and actions**. Check the configuration, development
   worktree, job ID, submitted commit, and available result and release commits.
3. Check whether the selected [endpoint](README.md#workflow-endpoints) succeeded.

Open **Earlier approval** for a previous implementation. Open **Earlier job**
for a preceding job in a shared release retry.

**CI status** shows the progress and result of each Telete workflow attempt.
Green shows success. Red shows failure or a condition that needs attention.
Yellow shows work in progress. Skipped and cancelled runs use the default text
color when they need no action.

**Implementation only** starts the Codex turn without a new managed CI
attempt. The sidebar filters chats by [draft approval status](../ashtray.md#approval-status).
It can show **CI needs attention** for an earlier attempt in the chat.

Use the **Resulting commit** and **Result ref** to find the revision that
Telete checked after a repair. Use **Responsible job**, **Stage**, **Blocker**,
and **Diagnostics** to investigate a job that needs attention. The responsible
job can be a different member of a shared release.

Read **Merged commit** to see which revision Telete published. If **Worktree
cleanup** appears, read the message for the affected job and worktree.

## Restore status or resume submission

- Restore access to the repository or queue volume if it is unavailable.
  Select **Refresh status**. Principia displays the last observed result if
  Telete cannot read the job or has pruned it.
- Correct the reported problem if **Resume submission** is available. For
  example, commit outstanding changes in the development worktree if
  preparation reports a dirty worktree. If the worktree is missing, restore
  the implementation branch at the recorded path. Select **Resume submission**
  to continue the same approval.
- Select **Refresh status** if submission started and the job receipt is
  unavailable. Principia looks up the original submission by its approval
  reference. The job can appear after Telete records it.

## Apply a job action

Use the action that appears in **Job details and actions**. Confirm the
action in the draft.

| Action | When to use it |
| --- | --- |
| **Accept committed repair** | Follow the repository's repair procedure to commit a fix based on the job's result ref. Enter the full commit ID in **Repair commit SHA**. |
| **Recover job** | Check the retained terminal evidence for a blocked execution. Recover the job when that evidence matches the blocked operation. |
| **Authorize merge** | Allow a waiting integration to proceed. |
| **Retry shared release** | Queue another attempt of the failed shared release. Follow the linked job. |
| **Request cancellation** | Request a stop at the next safe boundary. Follow the job until it settles. |

For jobs in the Principia repository, follow the
[Principia CI operating procedure](../../../ci/docs/operation.md).

## Keep job data and worktrees

Principia stores approved configurations, job links, and observed results
in its private profile. Telete stores the live queue and job evidence in the
state directory that the workflow selects.

When you delete a chat, Principia removes its managed CI records. Telete
can continue jobs after you delete their chat.

Principia verifies the packaged Telete executable and copies it to a
versioned path in its profile. Detached Telete workers can continue queued
work when Principia quits or the app bundle changes. Keep the versioned
executable copies and queue state while jobs can continue. Reopen Principia
to resume observation.

Keep the development worktree until the project retains its changes. When
integration is enabled, Telete can remove the worktree and its branch after
the merge. Ignored files can cause Telete to keep the worktree.

If the project enables cleanup, Principia can remove the worktree and its
ignored files after a successful job. It verifies that the worktree is clean
and its original branch still points to the submitted commit. It checks that
the primary checkout retains the commit and that Git refs retain any separate
result and release commits.
