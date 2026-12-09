import type { AppBridge } from "#src/shared/rpc";
import type { ChatSummary } from "./snapshots";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteDashboardSnapshot } from "#src/shared/telete-dashboard";
import { displayName } from "./conversation";
import { hasText } from "#src/shared/text";
import { useCallback } from "react";
import { useFeed } from "./feed";

interface JobTitleSource {
  readonly chats: readonly ChatSummary[];
  readonly listedChats: ReadonlyMap<string, ChatSummary>;
  readonly ready: boolean;
  readonly revision: number;
}

type Snapshot = DeepReadonly<TeleteDashboardSnapshot>;

const missingChatQuery = (snapshot: Snapshot | undefined, listedChats: ReadonlyMap<string, ChatSummary>): string => {
  if (!snapshot) { return ""; }
  const turnIds = snapshot.codex.turns.map(turn => turn.chatId);
  const jobIds = snapshot.queues.flatMap(({ data }) => {
    if (!data) { return []; }
    return [...data.running, ...data.waiting].map(job => job.threadId);
  });
  const ids = new Set([...turnIds, ...jobIds].filter(id => hasText(id)));
  const query = new URLSearchParams();
  for (const id of [...ids].toSorted()) {
    if (!listedChats.has(id)) { query.append("id", id); }
  }
  return query.toString();
};

const chatTitles = (summaries: readonly ChatSummary[]): Map<string, string> => {
  const titles = new Map<string, string>();
  for (const chat of summaries) {
    const title = displayName(chat, "");
    if (hasText(title)) { titles.set(chat.id, title); }
  }
  return titles;
};

const useMissingSummaries = (bridge: AppBridge, query: string, { ready, revision }: JobTitleSource): readonly ChatSummary[] => {
  const read = useCallback(async (): Promise<readonly ChatSummary[]> => {
    const ids = new URLSearchParams(query).getAll("id");
    const results = await Promise.allSettled(ids.map(async threadId => bridge.readChatSummary({ threadId })));
    return results.flatMap((result: Readonly<PromiseSettledResult<ChatSummary>>) => {
      if (result.status === "fulfilled") { return [result.value]; }
      return [];
    });
  }, [bridge, query]);
  const summaries = useFeed({ key: "active-job-titles", read, ready: ready && hasText(query), revision });
  return summaries.pages.at(0) ?? [];
};

const useActiveJobTitles = (bridge: AppBridge, snapshot: Snapshot | undefined, source: JobTitleSource): ReadonlyMap<string, string> => {
  const titles = chatTitles(source.chats);
  // A process sample can change every second while the set of source chats stays the same.
  const query = missingChatQuery(snapshot, source.listedChats);
  const summaries = useMissingSummaries(bridge, query, source);
  for (const [id, title] of chatTitles(summaries)) {
    if (!source.listedChats.has(id)) { titles.set(id, title); }
  }
  return titles;
};

export { type JobTitleSource, useActiveJobTitles };
