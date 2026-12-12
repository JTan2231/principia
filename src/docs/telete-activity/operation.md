# Use Active jobs

1. Select **Active jobs** in the sidebar.
2. Check **Codex App Server** for the active turn count.
   An idle server shows zero turns.
3. Find linked work by its chat title. Read the tag beside the title to identify
   the type of work, such as **Approved implementation** or **Telete job**.
4. Read **Activity** for the latest command or subagent interaction and its
   status. Read **Message** for the latest message the model sent, including
   progress updates.
5. Check each Telete job for its repository and its stage or wait reason.
   If the chat title is unavailable, the repository name appears as the job title.
6. Select **Open chat** on a linked entry to open its originating chat. For a
   managed submission, use [CI status](../managed-ci/operation.md#apply-a-job-action)
   to act on the job.

To read the same work from a chat or the command line, use the
[Active jobs tool](../../../tools/active-jobs/docs/active-jobs.md).

## Model updates

Each active Codex turn has its own previews. This includes each delegated
agent. The server, Telete jobs, and separate agent processes show only their
operating details.

Each preview appears after its first update. A new command leaves the last
message in place. A message appears when the model finishes sending it.
For turns that return structured data to Principia, **Message** shows only
progress updates.

The monitor shortens long previews with an ellipsis. Previews stay current
while the tab is closed and disappear when the turn ends.

## Ownership

Principia gives each desktop profile an identifier. The bundled Telete
executable records that identifier with a submission from Principia or a
descendant shell. This includes `./ci.sh submit` and `./ci.sh submit --follow`.
Principia also matches saved managed CI receipts by queue state root and job
ID. Other submissions can use the same repository and worker.

Each owned Telete job stays in the monitor until it settles. A job that
waits for a committed repair or merge authorization stays active. A detached
worker can continue after you close Principia or delete a chat. Reopen
Principia to resume observation.

## Parents and children

The server lists active chat, draft, observation, revision, discussion,
implementation, and job report turns. A delegated turn has its own completion
event. The monitor keeps the parent label while a child is active.

A Telete operation can launch an agent through a shell or project script.
The monitor follows the process ancestry and shows the agent beneath its job.
For example, the repair hook can run `codex exec --ephemeral`. The Telete job
and the Codex process are both active during that repair.

## Observation limits and recovery

The monitor receives turn events and samples macOS processes while the
desktop app runs. A short-lived process can exit between samples. A process
that detaches before its first observed parent link can have incomplete
ancestry. Principia recognizes the Codex executable and its agent commands.
A separate agent process requires process evidence.

The bundled Telete executable records the origin at submission. Older
submissions can appear when Principia has a saved managed CI receipt.
An older executable or a shell that removes the ownership environment can
leave a submission without an origin. A detached worker from an older release
can still launch that older executable. Let the worker finish and use the
bundled executable for new submissions.

Check observation messages when a source is unavailable. Restore access to
the named repository, configuration, or queue volume. Principia retries
observation and updates the last reported status. [Reconnect Codex](../runtime.md#recovery)
if it goes offline.
