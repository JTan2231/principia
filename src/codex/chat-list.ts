import type { CodexTransport } from "./transport";
import type { DiscussionRecord } from "./draft-discussion";
import { PAGE_SIZE } from "./turn-history";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadListResponse } from "./generated/v2/ThreadListResponse";
import { discussionThreadSource } from "./draft-discussion";
import { hasText } from "#src/shared/text";
import { reportThreadSource } from "./job-report-output";
import { revisionThreadSource } from "./revision-source";

const chatThread = (thread: Thread, discussion?: DiscussionRecord): Thread => {
  if (thread.threadSource === reportThreadSource) {
    throw new Error("Open CI status on the draft to read a job report.");
  }
  if (thread.threadSource === revisionThreadSource) {
    throw new Error("Open the saved Ashtray draft to see its revision.");
  }
  if (thread.threadSource === discussionThreadSource && !discussion) {
    throw new Error("Start a discussion from the saved Ashtray record.");
  }
  return thread;
};

// oxlint-disable-next-line eslint/max-statements -- Advance the cursor only when a page has no visible chats.
const listChatThreads = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  discussionPosted: (threadId: string) => Promise<boolean>,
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
    const candidates = data.filter(({ ephemeral, threadSource }) =>
      !ephemeral && threadSource !== reportThreadSource && threadSource !== revisionThreadSource,
    );
    // oxlint-disable-next-line eslint/no-await-in-loop -- Check visibility before deciding whether to advance the page.
    const visibility = await Promise.all(candidates.map(async ({ id, threadSource }) =>
      threadSource !== discussionThreadSource || discussionPosted(id),
    ));
    const chats = candidates.filter((_thread, index) => visibility[index]);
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
