# Principia build and CI

The build tooling packages Principia for Apple silicon Macs. This repository
uses Telete to check committed source and install a verified local build.

From the repository root, submit a committed change and follow the job.

```sh
./ci.sh submit --follow
```

- [Build and install](docs/build.md) covers source setup, local checks, the
  bundled Codex and Telete packages, and installation.
- [Operate CI](docs/operation.md) covers Telete setup, worktrees, job results,
  repair, and recovery.
- [Desktop managed CI](../src/docs/managed-ci/README.md) covers jobs that
  Principia starts from an approved draft.
- [Third-party software](../legal/README.md) covers distribution requirements.
