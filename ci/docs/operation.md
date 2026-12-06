# Operate Principia CI

## Set up Telete

Install Telete 0.8.3 or later, ShellCheck, and `jq` along with the
[local build tools](build.md#run-from-source). Read `man telete` before using
Telete.

CI uses the Bun version in [`package.json`](../../package.json). If Bun on
`PATH` has a different version or is missing, CI checks the matching installed
Hutch toolchain at `~/.hutch/toolchains/bun/VERSION/macos-arm64`.

## Create a worktree

Run `./ci.sh worktree PATH` to create a development worktree from the current
commit. Use a new path. The last path component becomes the branch name.
The primary checkout and its linked worktrees share one queue in Git's common
directory.

## Submit and observe

Commit changes to code, dependencies, packaging, or CI before submission.
Telete checks the selected commit in a private checkout.

Run the normal command to check, build, and install the app. Use
`--check-only` when validation alone is the agreed endpoint. Both commands
default to `HEAD`. To select another revision, place it after `submit`.

```sh
./ci.sh submit --follow
./ci.sh --check-only submit --follow
```

Record the job ID from the submission receipt. The receipt confirms queue
admission. Omit `--follow` to return after submission. Run `./ci.sh status JOB`
to inspect the job or `./ci.sh wait JOB` to wait for the result. Confirm that
the job succeeded before treating the workflow as complete.

For a background submission from a Codex chat, a Codex CLI with
`codex queue --resume` support can wake the submitting chat every three minutes
while the job can progress. Use `--follow` to observe the job directly.

## Checks and installation

CI runs ShellCheck, installs dependencies from the lockfile, prepares
Electrobun, and runs type-aware Oxlint and TypeScript. It prepares the
Codex package and [builds the signed app](build.md#check-and-build). A normal
job [installs that same verified app](build.md#install-a-signed-build).
A check-only job ends after the build.

CI reuses the verified Codex and Telete packages under `~/Library/Caches/Principia/ci`.
Set `PRINCIPIA_CI_CACHE` to an absolute path to use another cache directory.

Integrate the branch separately from installation. Remove the development
worktree once its changes are safely retained.

## Repair and recover

Submissions from a Codex chat with an available Codex CLI get one automatic
repair attempt after an ordinary check failure. Codex makes the repair in
Telete's private checkout. Telete checks the repair commit and uses its build
for any requested installation.

- Inspect `./ci.sh status JOB` to find the result commit after a repair.
  Preserve that commit when integrating the changes.
- Continue an `awaiting_repair` job by committing a fix based on the commit
  at the job's result ref. Run `./ci.sh repair JOB REVISION` and observe the
  same job.
- Read the retained diagnostics when a job fails. Fix the cause and commit
  the changes before submitting again.
- Inspect the retained command evidence for a blocked job. Run
  `./ci.sh recover JOB` when matching terminal evidence is available.

## Use managed CI for Principia

Open the checkout in Principia and select a workflow during draft approval.
The repository descriptor selects [check, build, and install](../workflow.json)
or [check and build](../check-only.json). The preparation hook uses Git's common
directory to select the same queue from any linked checkout. The terminal
wrapper selects the same configurations and adds its Codex wake and repair
hooks when available.

See [Ashtray drafts](../../src/docs/ashtray.md) for approval, recovery actions,
and the configuration interface for other repositories.
