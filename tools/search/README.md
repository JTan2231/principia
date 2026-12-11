# Principia search CLI

Search saved chats, Ashtray drafts, and Codex agent activity from a Principia
profile. Run the command with Bun 1.4.4. The command reads existing local
records and keeps its search data in memory for one invocation. Bun provides
all the runtime APIs. You can search while the desktop app is open or closed.

Run this command from the repository root.

```sh
bun tools/search/index.ts --type draft --limit 5 "release candidate"
```

See [Search options and data coverage](docs/search.md) for fields, profile
selection, and exit codes. See [Operate CI](../../ci/docs/operation.md#checks-merge-and-installation)
for the standalone CLI check.
