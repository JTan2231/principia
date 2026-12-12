import { parseArgs } from "node:util";
import { selectProfile } from "./profile";
import { defaultLimit, kinds, searchProfile } from "./query";
import { terminalText, type SearchResult } from "./search";

const usage = `Usage: bun tools/search/index.ts [options] <phrase>

Search saved Principia chats, drafts, and Codex agent activity.
Quote a phrase with spaces. Use -- before a phrase that starts with a dash.

  --type chat|draft|activity   Search one record type (default: all)
  --profile PATH               Select a Principia application data directory
  --limit NUMBER               Maximum results (default: 20)
  --json                       Write a JSON array
  -h, --help                   Show this help`;
const render = ({ deviceId, profileId, initiatorId, requesterId, kind, timestamp, id, threadId, parentThreadId, turnId, itemId, draftName, path, excerpt }: SearchResult): string => {
  const date = new Date(timestamp);
  const time = Number.isNaN(date.valueOf()) ? "" : date.toISOString();
  const location = [
    deviceId && `device=${deviceId}`,
    profileId && `profile=${profileId}`,
    initiatorId && `initiator=${initiatorId}`,
    requesterId && `requester=${requesterId}`,
    draftName && `draft=${draftName}`,
    threadId && `thread=${threadId}`,
    parentThreadId && `parent=${parentThreadId}`,
    turnId && `turn=${turnId}`,
    itemId && `item=${itemId}`,
    path,
  ].filter(Boolean).join(" ");
  return terminalText([time, kind, location || id, excerpt].filter(Boolean).join("  "));
};

const main = async (): Promise<number> => {
  const { values, positionals } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      limit: { type: "string" },
      profile: { type: "string" },
      type: { type: "string" },
    },
  });
  if (values.help) {
    console.log(usage);
    return 0;
  }
  const [query] = positionals;
  if (positionals.length !== 1 || !query?.trim()) {
    throw new Error("Enter one nonempty search phrase. See --help.");
  }
  const kind = kinds.find(value => value === values.type);
  if (values.type !== undefined && !kind) {
    throw new Error("--type must be chat, draft, or activity.");
  }
  const limit = values.limit === undefined ? defaultLimit : Number(values.limit);
  if ((values.limit !== undefined && !/^\d+$/u.test(values.limit)) || !Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("--limit must be a positive integer.");
  }

  const profile = await selectProfile(values.profile);
  const results = await searchProfile(profile, query, kind, limit);

  if (values.json) {
    console.log(JSON.stringify(results));
  } else {
    for (const result of results) {
      console.log(render(result));
    }
  }
  return results.length > 0 ? 0 : 1;
};

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`principia-search: ${terminalText(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 2;
}
