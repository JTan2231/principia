# Principia build and CI

The build tooling packages Principia for Apple silicon Macs. Telete checks
committed source and installs a verified local build.

From the repository root, submit a committed change and follow the job.

```sh
./ci.sh submit --follow
```

- [Build and install](docs/build.md) covers source setup, local checks, the
  bundled Codex package, and installation.
- [Operate CI](docs/operation.md) covers Telete setup, worktrees, job results,
  repair, and recovery.
- [Third-party software](../legal/README.md) covers distribution requirements.
