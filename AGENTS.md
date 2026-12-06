# Principia instructions

Keep the workflow simple.

## CI and worktrees

Read `man telete` before using Telete. Use Telete 0.8.3 or later.

Create development worktrees with `./ci.sh worktree PATH`. The directory name
becomes the branch name. Commit the source to check before submitting CI.
Telete runs the selected commit in a private checkout.

Run `./ci.sh submit` for changes to code, dependencies, packaging, or CI. A
normal job checks, builds, signs, and installs Principia locally. Use
`./ci.sh --check-only submit` when validation alone is the agreed endpoint.
Both commands accept a revision and `--follow`.

Record the job ID and use `./ci.sh status JOB` or `./ci.sh wait JOB` to verify
completion. A submission receipt confirms that the job entered the queue.
Check the reported result commit when Telete repairs a job. Use
`./ci.sh repair JOB REVISION` to continue a job awaiting a committed repair.
Use a failed job's retained diagnostics to fix the source before submitting
again. Use `./ci.sh recover JOB` for a blocked job with terminal evidence.
The primary checkout and its worktrees share one queue in Git's common directory.

Telete leaves branch integration and development worktree cleanup to the
developer. Remove a finished worktree once its changes are safely retained.
