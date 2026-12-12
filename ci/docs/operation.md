# Operate Principia CI

Use this procedure for the Principia repository. See
[Managed CI](../../src/docs/managed-ci/README.md) for the desktop workflow
that runs after draft approval.

## Set up Telete

Install Telete 0.8.3 or later on `PATH`. Install ShellCheck and `jq` along
with the [local build tools](build.md#run-from-source). Read `man telete`
before using Telete.

Make the Codex CLI available to the Telete worker and sign in as the
worker's user. For installation jobs, CI uses this CLI to resolve merge
conflicts. It runs Codex in an ephemeral, noninteractive session with
`--sandbox danger-full-access` and the worker's user permissions.

CI uses the Bun version in [`package.json`](../../package.json). If Bun on
`PATH` has a different version or is missing, CI checks the matching installed
Hutch toolchain at `~/.hutch/toolchains/bun/VERSION/macos-arm64`.

## Create a worktree

Run `./ci.sh worktree PATH` to create a development worktree from the current
commit. Use a new path. The last path component becomes the branch name.
The primary checkout and its linked worktrees share the `telete-state` queue
in Git's common directory.

## Submit and observe

Commit changes to code, dependencies, packaging, or CI before submission.
Telete checks the selected commit in a private checkout.

Run the normal command to check the change, merge it into local `master`,
and install the app. Use `--check-only` for validation alone. Both commands
default to `HEAD`. To select another revision, place it after `submit`.

```sh
./ci.sh submit --follow
./ci.sh --check-only submit --follow
```

Record the job ID from the submission receipt. The receipt confirms queue
admission. Omit `--follow` to return after submission. Run `./ci.sh status JOB`
to inspect the job or `./ci.sh wait JOB` to wait for the result. Confirm that
the job succeeded before treating the workflow as complete.

For a background submission through `./ci.sh` from a Codex chat, a Codex CLI
with `codex queue --resume` support can wake the submitting chat every three
minutes while the job can progress. Use `--follow` to observe the job directly.

## Checks, merge, and installation

CI runs ShellCheck, installs dependencies from the lockfile, prepares
Electrobun, and runs type-aware Oxlint and TypeScript. It prepares the
Codex and Telete packages and [builds the signed app](build.md#check-and-build).
A check-only job ends after the signed build.

Each desktop build checks both [Ashtray entry points](build.md#build-ashtray).
Run `bun run check:ashtray` to bundle the CLI and MCP server directly.

During the check stage, CI checks the types and builds the bundles for the
search CLI, the active jobs CLI, and the Principia MCP server. CI runs these
checks for changes in `tools/search/`, `tools/active-jobs/` or `src/profile/`.
Changes to `src/filesystem/read.ts`, `src/shared/active-jobs.ts` or
`src/shared/telete-dashboard.ts` also select the checks.

Run `bun run desktop:prepare` to resolve the shared desktop types. Then run
`bun run check:search` to check all three entry points directly.

CI compares the checked commit with its merge base on `master`. For a commit
in `master`, CI compares the commit with its first parent. The diff includes
files that move into or out of these locations.

### Installation batches

Desktop and terminal installation jobs share the `principia-install` target.
When the first member passes its check, Telete closes the batch over compatible
jobs already in the queue. Later jobs enter the next batch. Each member runs
its own check. The release waits for all members to pass.

Telete starts the first release from `master`. Each subsequent release also
includes the last successfully installed release. CI merges the checked
member commits in order in the release leader's private checkout. The
leader's submitted revision must contain `ci/compose.sh` and
`ci/merge-repair.sh`. Telete loads both hooks from that revision.

If a member has a merge conflict, Codex inspects the merge base, both sides,
and the conflicting paths. CI commits the resolution. Telete validates the
merge commit and resumes composition in the same release. The completed
member checks stay valid.

Telete prepares the signed app from the combined commit, updates local
`master`, and [installs the verified app](build.md#install-a-signed-build)
once for the batch. If `master` moves before publication, Telete recomposes
and prepares the candidate again. If installation fails, `master` keeps
the merged commit.

Run `./ci.sh --json status JOB` for any member. Read `release_id` to find the
shared release and `release_commit` to find its candidate when available.
Read `release` for the member list, blocker, and next action. A member in
`waiting_release` reports the leader's stage in `release_phase`.

Keep the `master` checkout clean so Telete can update it. If the job waits
for a merge because of local edits, commit or set aside those edits. Select
**Authorize merge** in the draft or run `./ci.sh merge JOB` with any member
ID to publish the prepared candidate for the batch.

CI reuses the verified Codex and Telete packages under `~/Library/Caches/Principia/ci`.
Set `PRINCIPIA_CI_CACHE` to an absolute path to use another cache directory.

After the merge, Telete removes the development worktree and branch it
created when they still contain the submitted commit, the worktree is
clean, and `master` retains the commit. Run `./ci.sh status JOB` from the
primary checkout to inspect the merge and cleanup result.

## Repair and recover

When a Codex chat submits through `./ci.sh` and the wrapper finds a Codex
CLI, Telete can attempt one automatic repair after an ordinary check failure.
Codex makes the repair in Telete's private checkout. Telete checks the repair
commit and includes it in the merge for an installation job.

- Inspect `./ci.sh status JOB` to find the result commit after a repair.
- Continue an `awaiting_repair` job by committing a fix based on the commit
  at the job's result ref. Run `./ci.sh repair JOB REVISION` and observe the
  same job.
- Inspect the shared failure in `./ci.sh --json status JOB` if merge repair
  fails. Read the stage, reason, and retained diagnostics. For a source
  conflict, use the diagnostics to correct the affected change, commit it,
  and submit the corrected revision with the other changes needed for the
  release. For a worker failure, restore the worker prerequisite and run
  `./ci.sh retry JOB` with any retained member ID to retry the failed release.
- Read the retained diagnostics when a job fails. Fix the cause and commit
  the changes before submitting again.
- Inspect the retained command evidence for a blocked job. Run
  `./ci.sh recover JOB` when matching terminal evidence is available.

## Use managed CI for Principia

Open the checkout in Principia and select a workflow during
[draft approval](../../src/docs/ashtray.md#approve-a-draft). The repository's
[workflow descriptor](../../principia-ci.json) offers the same configurations
as `./ci.sh`.

| Desktop workflow | Terminal command | Configuration |
| --- | --- | --- |
| **Check, merge, and install** | `./ci.sh submit` | [`ci/workflow.json`](../workflow.json) |
| **Check and build** | `./ci.sh --check-only submit` | [`ci/check-only.json`](../check-only.json) |

Principia uses its bundled Telete. The repository's desktop preparation hook
sets the repository and queue paths so that desktop and terminal jobs use the
same queue. Both installation workflows use the same merge repair command.
The terminal wrapper also supplies the Codex wake and individual check
repair hooks described above.

Follow the job in the [desktop CI panel](../../src/docs/managed-ci/operation.md)
or use `./ci.sh status JOB` from the repository.
