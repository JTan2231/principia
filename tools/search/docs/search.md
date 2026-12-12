# Search options and data coverage

Search matches literal text without regard to case. Use the
[standalone Ashtray CLI](../../../apps/ashtray/docs/commands.md#search-the-store)
to search drafts and observations in the standalone store.

## CLI

Pass one nonempty search phrase. Quote a phrase that contains spaces. Put
`--` before a phrase that starts with a dash. The command keeps its search
data in memory for one invocation.

| Option | Purpose |
| --- | --- |
| `--type chat\|draft\|activity` | Search one record type. The default searches all three. |
| `--profile PATH` | Use the Principia application data directory at `PATH`. |
| `--limit NUMBER` | Return up to this many matches. The default is 20. |
| `--json` | Return a JSON array for use in scripts. |
| `-h`, `--help` | Show usage. |

On macOS, automatic selection uses the sole profile under
`~/Library/Application Support/dev.principia.chat`. Use `--profile PATH`
when more than one profile exists or when your profile is elsewhere. Give
the path to the parent directory of the profile's `codex` directory.

## Search with Codex

Ask Codex in Principia to find a phrase in saved records. The read-only
`search` tool from the `principia` MCP server is available in chats and to
their delegated agents. All callers search the open app's profile across
projects and the profile workspace.

| Argument | Purpose |
| --- | --- |
| `phrase` | Search for one nonempty phrase. |
| `type` | Search `chat`, `draft`, or `activity`. Omit this argument to search all three. |
| `limit` | Return up to this many matches. Use an integer from 1 to 100. The default is 20. |

The tool returns the matches in `structuredContent.results`. An empty
`results` array means the search found zero matches. If the input is invalid
or a required source cannot be read, the tool returns an error.

Use the [Ashtray MCP server](../../../apps/ashtray/docs/mcp.md#use-ashtray-in-principia)
to search drafts and observations in the chat's project. A chat without a
project uses the profile workspace store.

## Searchable fields

| Record type | Fields |
| --- | --- |
| `chat` | Saved thread titles, user messages, and assistant replies. |
| `draft` | Draft names, system names, layers, proposed changes, and references. |
| `activity` | Saved commentary, plans, reasoning summaries, commands, changed file paths, tool names, and subagent activity. |

Chat search covers current and archived threads. It reads paginated history
from the profile's Codex databases and legacy history from saved `.jsonl` or
`.jsonl.zst` rollouts. Search applies saved turn reversions.
Activity search covers records that Codex saved in that history, including
activity from delegated threads. It includes the parent thread ID when Codex
recorded the link. Use [Active jobs](../../active-jobs/docs/active-jobs.md)
to read live work from Codex or the command line.

Draft search reads current drafts from saved chats in the selected profile.
It also reads earlier drafts from the project and workspace stores. A
thread or saved discussion must link each earlier draft to its store.

Each draft name appears at most once per store. The current chat record
takes precedence. The timestamp is the last modification time of the chat
record or the earlier draft file.

## Results

Each result contains a short excerpt and the source identifiers available for
that record. Search sorts results by timestamp, newest first. It uses the
record ID to order results with the same time. JSON timestamps are Unix
milliseconds. CLI text output uses UTC and escapes control characters.

### CLI exit codes

| Exit code | Meaning |
| --- | --- |
| 0 | The command found at least one match or printed help. |
| 1 | The command found zero matches. JSON output is `[]`. |
| 2 | Input is invalid or a required source could not be read. Read the diagnostic on standard error. |

## Device information

Chat and activity results include the owning `profileId` when available.
The `deviceId` identifies the execution device. The `initiatorId` identifies
the device that started the chat. The `requesterId` identifies the device
that requested the turn. An absent ID means that the origin is unknown.
Search reads the selected profile. Open [Devices](../../../src/docs/devices.md)
to view history across paired hosts.
