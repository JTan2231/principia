# Ashtray MCP server

The Ashtray server uses newline-delimited JSON-RPC over standard input
and output. It supports initialization, ping, `tools/list`, and
`tools/call`. Use protocol version `2025-11-25` or `2025-06-18`.

## Start a standalone server

Run `bun run ashtray:mcp` from the repository root. For read-only access,
run `bun apps/ashtray/mcp/index.ts --read-only`.

Use the following command for the installed app. Pass the executable and
arguments separately in an MCP client. Expand the home directory to its
absolute path. The desktop app can remain closed.

```sh
contents="$HOME/Applications/Principia.app/Contents"
"$contents/MacOS/bun" --no-env-file "$contents/Resources/app/ashtray/mcp/index.ts"
```

The standalone server uses `~/.ashtray` by default. Pass `--store PATH`
at startup to select a [store](storage.md) by absolute path. The server has
full access to that store by default. Use `--read-only` to limit clients
to search, list, and show tools.

To inspect a Principia store, [set `store`](storage.md#find-a-principia-store)
and start a read-only server from the repository root.

```sh
bun apps/ashtray/mcp/index.ts --read-only --store "$store"
```

## Use Ashtray in Principia

Ask Codex to find Ashtray observations with the word “settlement”.
The `ashtray` MCP server searches the chat’s project store. Chats without
a project use the profile’s workspace store.

The [`principia` server](../../../tools/search/docs/search.md#search-with-codex)
searches the active profile across projects.

Principia starts Ashtray with `--managed` alone. It supplies the absolute
profile Ashtray directory in `PRINCIPIA_ASHTRAY_ROOT`. It selects a project
hash or `workspace` in `PRINCIPIA_ASHTRAY_SCOPE`. It sets
`PRINCIPIA_ASHTRAY_ACCESS` to `read` or `write`. The server requires all
three values at startup. Each tool call uses the same store.

Ordinary **Full Access** chats can change records outside the reserved
`principia-` namespace.
**Read-only** and **Ask for Approval** chats have read tools. Drafts,
observations, revisions, discussions, and implementation turns also have
read tools. Principia reloads the chat configuration when the store or
access changes. The automatic naming helper has no MCP tools.

Use the [desktop review controls](../../../src/docs/ashtray.md) to save,
revise, and approve a managed draft. The standalone interfaces change
files directly. They do not update chat history or approval records.

## Call a tool

Use the [CLI field rules](commands.md) for tool arguments. Each tool
takes one object. Brackets mark optional fields. Supply at least one
optional field on each edit. Fields are strings except `pair`, an array
of two strings, and `regex`, a boolean. Supply the complete JSON text
as a string for `json`. Use `c1` format for an entry ID.

| Tool | Fields |
| --- | --- |
| `search` | `[title] [edge] [regex]` |
| `draft_create`, `observation_create` | `name` |
| `draft_set`, `observation_set` | `name json` |
| `draft_list`, `observation_list` | Empty object |
| `draft_rename`, `observation_rename` | `name new` |
| `draft_delete`, `observation_delete` | `name` |
| `draft_show` | `name [pair] [layer]` |
| `observation_show` | `name [pair]` |
| `system_add`, `observation_system_add` | `matrix name` |
| `system_list`, `observation_system_list` | `matrix` |
| `system_rename`, `observation_system_rename` | `matrix old new` |
| `system_delete`, `observation_system_delete` | `matrix name` |
| `layer_add`, `layer_delete` | `draft name` |
| `layer_list` | `draft` |
| `layer_rename` | `draft old new` |
| `change_add` | `draft system_a system_b kind objective [layer] [references]` |
| `change_edit` | `draft id [objective] [references] [kind] [pair] [layer]` |
| `change_delete` | `draft id` |
| `observation_connection_add` | `observation system_a system_b description` |
| `observation_connection_edit` | `observation id [description] [pair]` |
| `observation_connection_delete` | `observation id` |

For example, send this request after initialization.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"draft_show","arguments":{"name":"billing","pair":["ledger","ledger"]}}}
```

Read `structuredContent` or the equivalent JSON text in `content`.
A list returns `names`. A show operation returns the record name, active
filters, and `matrix` with its systems, layers, selected entries, type,
and next counter. Entry IDs have the `c` prefix. Counters are decimal
strings. A write returns the operation, name, and applicable entry ID or
destination. Search returns `records` and `failures`.

Check `isError` before you use the result. An incomplete search retains
the available records. For other operation errors, read `error` and
correct the arguments or file access. Invalid protocol messages and
unknown tools return JSON-RPC errors.
