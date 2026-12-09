# Operate Telete Activity

## Follow work

1. Select **Telete** in the sidebar to open or return to the monitor tab.
2. Check **Needs attention** for the required action and its job ID.
3. Check **Running** for each job's repository, phase, and reported stage.
4. Check **Waiting** for the reason Telete gives for each waiting job.
   Check **Shared slot** to see the recorded holder. A previous boot record
   identifies an earlier holder.
5. Check **Recent outcomes** for completed jobs that Telete still retains.
   Telete reports up to 128 outcomes per queue.
6. Check **Shared releases** for member phases, the failure source, and the
   job ID to use for the reported action.
7. Select **Open chat** to open a linked approval, including one hidden by
   history filters. Use [CI status](../managed-ci/operation.md#read-the-result)
   for job details and [job actions](../managed-ci/operation.md#apply-a-job-action).

Select a chat or composer in the [tab list](../conversations.md#use-workspace-tabs) to return to it.

Job and release status labels use the same colors as
[CI status](../managed-ci/operation.md#read-the-result).

## Dismiss an action

1. Select **Telete** in the sidebar.
2. Select **Dismiss** on the action in **Needs attention**.
3. Read the error and select **Dismiss** again if the save fails.

Principia saves the dismissal in its local profile. It keeps the action
hidden across refreshes and app restarts. If Telete reports a different
action for the same job, Principia shows it in **Needs attention**. Telete
keeps the job and its records.

## Find older queues

Telete reports queues from its local account catalog and shared scheduler
while Codex is offline. The view also checks saved managed CI submissions.
When Codex is online, the view checks project workflows for older queues.

1. Add the repository as a [project folder](../conversations.md#project-folders)
   when an older queue is missing.
2. Set up a [project workflow](../managed-ci/configuration.md#define-a-workflow)
   that selects its Telete config, or put `telete.json` at the repository root.
3. Wait for the view to check the project again.

A later Telete queue mutation also adds a bound queue to the account catalog.
For direct observation of an older queue, run
`telete --config FILE activity --json` with its config.

## Read observation status

The view shows each queue as it reports. Returning to the view shows the
last observations immediately. Principia refreshes while the view is open.

- Read the first-observation message while the initial report is in progress.
- Read **No activity reported** after a complete observation finds no work
  that needs attention, is running or waiting, or has a retained outcome.
- Read the discovery message if some queues may be missing. Restore access
  to the named config, repository, or volume as applicable.
- Read the report error if observation stops. Principia tries again while
  the view is open.
- Check the last successful observation time and current error for a stale
  queue. Restore access when the error refers to the repository or queue
  volume. Check the next observation for recovery.

Open **Observation details** to check observer setup time, the time to the
first account record, the total report time, and the read duration for each
queue. The time to the first record includes account discovery. The queue
read durations measure individual reads after discovery. A queue can report
an error while other queues continue to report.
