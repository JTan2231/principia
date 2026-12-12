# Read active jobs

Each request reads one snapshot from the running desktop. The snapshot
covers the selected profile across all projects. It follows the monitor's
[ownership rules](../../../src/docs/telete-activity/operation.md#ownership).
It includes jobs that wait for a repair or approval.

## Ask Codex

Ask “Which delegated agents are active, and which chats started them?”
Chats and delegated agents can call the read-only `active_jobs` tool on the
`principia` MCP server. Pass `{}`. The tool uses the open app's profile.

The tool returns the snapshot in `structuredContent` and as JSON text in
`content`. An invalid argument or a failed request gives a tool error.

## Use the CLI

1. Open Principia with the profile you want to inspect.
2. Run `bun tools/active-jobs/index.ts` from the repository root.
3. Read the observation status before you check the job tree. Indentation
   shows parent and child work. The CLI shows times in UTC and escapes
   control characters in text.

| Option | Purpose |
| --- | --- |
| `--profile PATH` | Select the application data directory that contains the profile's `codex` directory. |
| `--json` | Write the same JSON object as the MCP tool. |
| `-h`, `--help` | Show usage. |

The CLI selects the sole profile under
`~/Library/Application Support/dev.principia.chat`. Use `--profile` for
multiple profiles or a different location. For example, read the development
profile as JSON.

```sh
bun tools/active-jobs/index.ts --json \
  --profile "$HOME/Library/Application Support/dev.principia.chat/dev"
```

The CLI exits with code 0 for help or a valid snapshot. This includes idle
and incomplete observations. For invalid input or a failed request, the CLI
writes a diagnostic to standard error and exits with code 2.

## Interpret the snapshot

JSON times are Unix milliseconds. Optional fields appear when available.

| Field | Meaning |
| --- | --- |
| `capturedAt` | Time when the desktop read the monitor. Each source updates independently. |
| `complete` | All sources have reported successfully. |
| `codex` | App Server `pid`, connection status (`connecting`, `error`, `stale`), and `turns`. |
| `codex.turns[]` | Work `label`, `threadId`, `turnId`, linked `chatId`, and `title`. Delegated turns can include `parentThreadId`, `parentTurnId`, and `parentLabel`. |
| `processes` | Last successful `observedAt`, `error`, `stale`, and `agents`. |
| `processes.agents[]` | Process `id`, `pid`, and `label`. Parent links can include `parentId`, `parentLabel`, `serverPid`, or a Telete `stateRoot` and `jobId`. |
| `telete` | Report `phase` (`observing`, `complete`, `partial`, or `stopped`), `errors`, and `queues`. |
| `telete.queues[]` | Queue `id`, `stateRoot`, `repository`, `observedAt`, `lastSuccessAt`, `error`, `stale`, and the `running` and `waiting` lists. A queue appears when it has active work or a read error. |
| Each Telete job | Job `id`, `phase`, `stage`, wait `reason`, `updatedAt`, linked `threadId`, and `title`. Use the queue's `stateRoot` with the job ID. |

An idle Codex App Server has zero turns. Other work can still be active.
The CLI shows **No active jobs.** only when `complete` is true and all
turn, agent, and job lists are empty. The turn that calls the MCP tool can
appear in its own result.

A missing chat title leaves the work and its identifiers visible. Use
[search](../../search/docs/search.md) to find saved activity after work ends.

## Recover from an incomplete or failed request

- Check `error`, `errors`, and `stale` when `complete` is false. A stale
  source can show its last successful observation. Wait for the next
  observation and request a new snapshot. See
  [Observation limits and recovery](../../../src/docs/telete-activity/operation.md#observation-limits-and-recovery).
- Keep one desktop instance open for the selected profile. Close extra
  instances if the tool reports multiple desktops.
- Check the profile path if the desktop is unavailable. Restart Principia
  if the desktop fails to respond within three seconds. A detached Telete
  job can continue while the desktop is closed.
