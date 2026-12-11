# Principia search

Search saved chats, Ashtray drafts, and Codex agent activity from a Principia
profile.

Ask Codex in Principia to search saved drafts for “release candidate.”

Run the command below from the repository root with Bun 1.4.4. The command
works while the desktop app is open or closed.

```sh
bun tools/search/index.ts --type draft --limit 5 "release candidate"
```

See [Search options and data coverage](docs/search.md) for the CLI and MCP
interfaces. See [Operate CI](../../ci/docs/operation.md#checks-merge-and-installation)
for the search checks.
