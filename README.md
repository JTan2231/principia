# Principia

Principia is a local desktop chat application for Apple silicon Macs. It runs
a bundled Codex App Server and lets you start chats in local project folders.
It can submit changes from approved drafts to Telete for managed CI.

- [Use Principia](src/README.md)
- [Use managed CI in the desktop app](src/docs/managed-ci/README.md)
- [Run from source](ci/docs/build.md#run-from-source)
- [Build and delivery](ci/README.md)
- [Operate CI](ci/docs/operation.md)
- [Third-party software and distribution](legal/README.md)

## CI

Commit the changes. Submit the commit and follow the job:

```sh
./ci.sh submit --follow
```

Use `./ci.sh --check-only submit --follow` to check and build the commit.
See [Submit and observe](ci/docs/operation.md#submit-and-observe) for when
each job is complete.
