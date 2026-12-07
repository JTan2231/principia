import type { CodexTransport } from "./transport";
import { PAGE_SIZE } from "./turn-history";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadListResponse } from "./generated/v2/ThreadListResponse";
import { hasText } from "#src/shared/text";
import { reportThreadSource } from "./job-report-output";

const chatThread = (thread: Thread): Thread => {
  if (thread.threadSource === reportThreadSource) {
    throw new Error("Open CI status on the draft to read a job report.");
  }
  return thread;
};

// oxlint-disable-next-line eslint/max-statements -- Advance the cursor only when a page has no visible chats.
const listChatThreads = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  firstCursor?: string,
): Promise<Pick<ThreadListResponse, "data" | "nextCursor">> => {
  const seen = new Set<string>();
  let cursor = firstCursor;
  for (;;) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Skip empty filtered pages using their continuation cursor.
    const { data, nextCursor } = await transport.request("thread/list", {
      archived: false,
      cursor,
      limit: PAGE_SIZE,
      modelProviders: [],
      sortDirection: "desc",
      sortKey: "updated_at",
      sourceKinds: ["vscode", "appServer"],
    });
    const chats = data.filter((thread) => !thread.ephemeral && thread.threadSource !== reportThreadSource);
    if (chats.length > 0 || !hasText(nextCursor)) {
      return { data: chats, nextCursor };
    }
    if (nextCursor === cursor || seen.has(nextCursor)) {
      throw new Error("Codex repeated a chat cursor.");
    }
    seen.add(nextCursor);
    cursor = nextCursor;
  }
};

export { chatThread, listChatThreads };
