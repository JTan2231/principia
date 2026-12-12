# Principia

I've been getting tired of manually instructing agents to use
various tools I've put together for them. They often forget,
I often forget, and things slip into the nether. If it's precise
enough to be code, it should be code. Principia is thus an
instantiation of my SDLC workflows in an agentic era.

- [Use Principia](src/README.md)
- [Use the Ashtray CLI and MCP server](apps/ashtray/README.md)
- [View active jobs with Codex or the CLI](tools/active-jobs/README.md)
- [Search Principia from the command line](tools/search/README.md)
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
