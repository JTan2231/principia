# Principia instructions

Keep the workflow simple.

## Documentation

Keep documentation with the system or subsystem that owns its rules. Keep the
root README to purpose, CI examples, and documentation links. Give each system
README a purpose, a small example, and links to the detailed rules.

Keep each full explanation in one owning document. State required behavior,
supported limits, procedures, and recovery in positive terms. Start procedure
steps with an action verb.

Use the ASD-STE100 Issue 9 house style. Use short, active sentences and one
subject per paragraph. Preserve meaning, technical terms, interface labels,
commands, and field names. Preserve third-party legal text exactly.

## CI and worktrees

Keep Principia free of automated tests, including unit tests and browser tests.
Do not add or run smoke tests.

Read `man telete` before using Telete. Use Telete 0.8.3 or later.

For an Ashtray draft approved with **Approve with CI**, commit the changes in
the worktree that Principia creates. Leave the worktree clean and in place.
End the implementation turn after you report the commit. Principia submits
the selected workflow and handles worktree cleanup.

For work outside **Approve with CI**, use the terminal procedure below.

Create development worktrees with `./ci.sh worktree PATH`. Commit the source
to check before submitting CI.

Run `./ci.sh submit` for changes to code, dependencies, packaging, or CI. A
normal job checks, builds, signs, and installs Principia locally. Use
`./ci.sh --check-only submit` when validation alone is the agreed endpoint.

Record the job ID. Verify completion with `./ci.sh status JOB` or
`./ci.sh wait JOB`. Check the reported result commit after a repair. Follow
the [CI operating procedure](ci/docs/operation.md) to repair or recover a job.

Handle branch integration separately from CI. Remove the development worktree
when its changes are safely retained.
