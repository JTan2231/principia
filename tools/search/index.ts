import { parseArgs } from "node:util";
import { searchCodex } from "./codex";
import { searchDrafts } from "./drafts";
import { selectProfile } from "./profile";
import { collectMatches, terminalText, type SearchKind, type SearchResult } from "./search";

const usage = `Usage: bun tools/search/index.ts [options] <phrase>

Search saved Principia chats, drafts, and Codex agent activity.
Quote a phrase with spaces. Use -- before a phrase that starts with a dash.

  --type chat|draft|activity   Search one record type (default: all)
  --profile PATH               Select a Principia application data directory
  --limit NUMBER               Maximum results (default: 20)
  --json                       Write a JSON array
  -h, --help                   Show this help`;
const kinds: readonly SearchKind[] = ["chat", "draft", "activity"];
const defaultLimit = 20;

const render = ({ kind, timestamp, id, threadId, parentThreadId, turnId, itemId, draftName, path, excerpt }: SearchResult): string => {
  const date = new Date(timestamp);
  const time = Number.isNaN(date.valueOf()) ? "" : date.toISOString();
  const location = [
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
  const selected = new Set(kind ? [kind] : kinds);
  const { offer, results } = collectMatches(query, limit);
  if (selected.has("chat") || selected.has("activity")) {
    await searchCodex(profile, selected, offer);
  }
  if (selected.has("draft")) {
    await searchDrafts(profile, offer);
  }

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
