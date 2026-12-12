# Principia build and CI

The build tooling packages Principia for Apple silicon Macs. Telete checks
committed changes, merges them into local `master`, and installs the app.

From the repository root, submit a committed change and follow the job.

```sh
./ci.sh submit --follow
```

- [Build and install](docs/build.md) covers source setup, local checks, the
  bundled Codex and Telete packages, and installation.
- [Build Ashtray](docs/build.md#build-ashtray) covers the TypeScript app and its entry points.
- [Operate CI](docs/operation.md) covers Telete setup, worktrees, job results,
  repair, and recovery.
- [Desktop managed CI](../src/docs/managed-ci/README.md) covers jobs that
  Principia starts from an approved draft.
- [Third-party software](../legal/README.md) covers distribution requirements.
