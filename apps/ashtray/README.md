# Ashtray

Ashtray records proposals and observations as matrices. Each entry connects
two systems. Use the same system twice for an entry within that system.

[Open a draft in Principia](../../src/docs/ashtray.md#create-a-draft), or
run these commands from the Principia repository with the pinned Bun runtime.

```sh
bun run ashtray draft create billing
bun run ashtray system add billing ledger
bun run ashtray change add billing ledger ledger addition "Record the currency."
bun run ashtray draft show billing
```

The desktop app, CLI, and MCP server use the same local files. The CLI and
standalone MCP server also work when Principia is closed.

- [Run the CLI and manage matrices](docs/commands.md)
- [Use the MCP tools and select access](docs/mcp.md)
- [Read, restore, and recover files](docs/storage.md)
- [Review a proposal or discuss an observation](../../src/docs/ashtray.md)
- [Build Ashtray with Principia](../../ci/docs/build.md#build-ashtray)
