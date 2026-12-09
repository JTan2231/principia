import { discussionPreview, discussionThreadSource } from "./draft-discussion";
import type { ChatDeletionFork } from "#src/shared/rpc";
import type { CodexTransport } from "./transport";
import type { DiscussionRecord } from "./draft-discussion";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadSourceKind } from "./generated/v2/ThreadSourceKind";
import { hasText } from "#src/shared/text";
import { isMissingThread } from "./rpc-error";
import { optional } from "./protocol-fields";
import { pages } from "./pages";
import { revisionThreadSource } from "./revision-source";

const PAGE_SIZE = 25;
const SOURCE_KINDS: readonly ThreadSourceKind[] = [
  "cli", "vscode", "exec", "appServer", "subAgent", "subAgentReview", "subAgentCompact",
  "subAgentThreadSpawn", "subAgentOther", "unknown",
];

interface ListedThread {
  readonly archived: boolean;
  readonly thread: Thread;
}

interface ChatDeletionScope {
  readonly activeIds: string[];
  readonly affectedIds: string[];
  readonly forks: ChatDeletionFork[];
  readonly subtreeIds: ReadonlyMap<string, readonly string[]>;
}

type ThreadIndex = Readonly<Pick<ReadonlyMap<string, ListedThread>, "get" | "values">>;
type ChildLookup = Readonly<Pick<ReadonlyMap<string, readonly string[]>, "get">>;

const readThread = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  threadId: string,
  archived: boolean,
): Promise<ListedThread | undefined> => {
  const response = await transport.request("thread/read", { threadId }).catch((error: unknown) => {
    if (isMissingThread(error, threadId)) {
      return optional<{ readonly thread: Thread }>();
    }
    throw error;
  });
  const thread = response?.thread;
  if (thread && (!thread.ephemeral || hasText(thread.parentThreadId))) {
    return { archived, thread };
  }
  return optional();
};

const readListedThreads = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  ids: readonly string[],
  archived: boolean,
): Promise<ListedThread[]> => {
  const threads = await Promise.all(ids.map(async (id) => readThread(transport, id, archived)));
  return threads.flatMap((thread: Readonly<ListedThread> | undefined) => {
    if (thread) {
      return [thread];
    }
    return [];
  });
};

const listThreads = async (transport: Readonly<Pick<CodexTransport, "request">>, archived: boolean): Promise<ListedThread[]> => {
  const chats = pages(
    async (cursor) => transport.request("thread/list", {
      archived,
      cursor,
      limit: PAGE_SIZE,
      modelProviders: [],
      sortKey: "created_at",
      sourceKinds: [...SOURCE_KINDS],
    }),
    "chat deletion",
  );
  const listed: ListedThread[] = [];
  for await (const data of chats) {
    const ids = data.map(({ id }: Thread) => id);
    const threads = await readListedThreads(transport, ids, archived);
    listed.push(...threads);
  }
  return listed;
};

const listLoadedThreads = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  known: Readonly<Pick<ReadonlySet<string>, "has">>,
): Promise<ListedThread[]> => {
  const loaded = pages(
    async (cursor) => transport.request("thread/loaded/list", { cursor, limit: PAGE_SIZE }),
    "loaded chat",
  );
  const listed: ListedThread[] = [];
  for await (const data of loaded) {
    const missing = data.filter((id) => !known.has(id));
    const threads = await readListedThreads(transport, missing, false);
    listed.push(...threads);
  }
  return listed;
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Add the link to an index owned by the current traversal.
const addChild = (children: Map<string, string[]>, parent: string, child: string): void => {
  const previous = children.get(parent);
  if (previous) {
    previous.push(child);
  } else {
    children.set(parent, [child]);
  }
};

interface Visit {
  readonly id: string;
  readonly leaving: boolean;
}

// oxlint-disable-next-line eslint/max-statements -- Track both traversal states to detect cycles without recursion.
const descendantsFirst = (root: string, children: ChildLookup): string[] => {
  const pending: Visit[] = [{ id: root, leaving: false }];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  for (let next = pending.pop(); next; next = pending.pop()) {
    if (next.leaving) {
      visiting.delete(next.id);
      visited.add(next.id);
    } else if (!visited.has(next.id)) {
      if (visiting.has(next.id)) {
        throw new Error("Codex returned a cycle in the chat history.");
      }
      visiting.add(next.id);
      pending.push({ id: next.id, leaving: true });
      for (const id of children.get(next.id) ?? []) {
        pending.push({ id, leaving: false });
      }
    }
  }
  return [...visited];
};

const threadRelations = (threads: ThreadIndex): {
  readonly children: ChildLookup;
  readonly spawned: ChildLookup;
} => {
  const children = new Map<string, string[]>();
  const spawned = new Map<string, string[]>();
  for (const { thread: { forkedFromId, id, parentThreadId } } of threads.values()) {
    if (hasText(parentThreadId)) {
      addChild(children, parentThreadId, id);
      addChild(spawned, parentThreadId, id);
    }
    if (hasText(forkedFromId)) {
      addChild(children, forkedFromId, id);
    }
  }
  return { children, spawned };
};

const groupSubtrees = (
  affectedIds: readonly string[],
  threadId: string,
  { threads, spawned }: Readonly<{ threads: ThreadIndex; spawned: ChildLookup }>,
): {
  readonly roots: ReadonlyMap<string, string>;
  readonly subtreeIds: ReadonlyMap<string, readonly string[]>;
} => {
  const affected = new Set(affectedIds);
  const rootIds = affectedIds.filter((id) => {
    const parent = threads.get(id)?.thread.parentThreadId;
    return id === threadId || !hasText(parent) || !affected.has(parent);
  });
  const subtreeIds = new Map(rootIds.map((id) => [id, descendantsFirst(id, spawned).filter((child) => child !== id)]));
  const roots = new Map<string, string>();
  for (const [root, subtree] of subtreeIds) {
    for (const id of [root, ...subtree]) {
      roots.set(id, root);
    }
  }
  return { roots, subtreeIds };
};

type SpawnRoots = Readonly<Pick<ReadonlyMap<string, string>, "entries" | "get">>;

const groupForks = (threads: ThreadIndex, roots: SpawnRoots): ChildLookup => {
  const groups = new Map<string, string[]>();
  for (const [id, root] of roots.entries()) {
    const source = threads.get(id)?.thread.forkedFromId;
    if (hasText(source)) {
      const sourceRoot = roots.get(source);
      if (hasText(sourceRoot) && sourceRoot !== root) {
        addChild(groups, sourceRoot, root);
      }
    }
  }
  return groups;
};

const listedName = ({ name, preview }: Readonly<Pick<Thread, "name" | "preview">>): string | undefined => {
  const title = name?.trim();
  if (hasText(title)) {
    return title;
  }
  const previewText = preview.trim();
  if (hasText(previewText)) {
    return previewText;
  }
  return optional();
};

const describeDiscussionFork = (
  fork: Readonly<Pick<ChatDeletionFork, "archived" | "id" | "name">>,
  discussion?: Readonly<DiscussionRecord>,
): ChatDeletionFork => {
  if (discussion?.type === "ashtray-observation") {
    return { ...fork, name: discussionPreview(discussion), type: "observation-discussion" };
  }
  if (discussion) {
    return { ...fork, name: discussionPreview(discussion), type: "draft-discussion" };
  }
  return { ...fork, type: "draft-discussion" };
};

const describeFork = async (
  { archived, thread }: Readonly<ListedThread>,
  readDiscussion?: (threadId: string) => Promise<DiscussionRecord | undefined>,
): Promise<ChatDeletionFork> => {
  const { id, threadSource } = thread;
  const name = listedName(thread);
  if (threadSource === revisionThreadSource) {
    return { archived, id, name: name ?? "Ashtray revision", type: "ashtray-revision" };
  }
  if (threadSource === discussionThreadSource) {
    const discussion = await readDiscussion?.(id).catch(() => optional<DiscussionRecord>());
    return describeDiscussionFork({ archived, id, name: name ?? "Draft discussion" }, discussion);
  }
  return { archived, id, name: name ?? "Untitled chat", type: "chat" };
};

const loadDeletionThreads = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  threadId: string,
): Promise<Map<string, ListedThread>> => {
  const [archived, current] = await Promise.all([listThreads(transport, true), listThreads(transport, false)]);
  const known = new Set([...archived, ...current].map(({ thread }: Readonly<ListedThread>) => thread.id));
  // Unarchived chats with an empty preview can be absent from the saved list.
  const loaded = await listLoadedThreads(transport, known);
  const threads = new Map([...archived, ...current, ...loaded].map((listed: Readonly<ListedThread>) => [listed.thread.id, listed]));
  if (!threads.has(threadId)) {
    const selected = await readThread(transport, threadId, false);
    if (selected) {
      threads.set(threadId, selected);
    }
  }
  return threads;
};

const chatDeletionScope = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  threadId: string,
  readDiscussion?: (threadId: string) => Promise<DiscussionRecord | undefined>,
): Promise<ChatDeletionScope> => {
  const threads = await loadDeletionThreads(transport, threadId);
  const { children, spawned } = threadRelations(threads);
  if (!threads.has(threadId) && (spawned.get(threadId)?.length ?? 0) === 0) {
    throw new Error("Codex could not find this chat.");
  }
  const affectedIds = descendantsFirst(threadId, children);
  const { roots, subtreeIds } = groupSubtrees(affectedIds, threadId, { spawned, threads });
  // Collapse each Codex-owned spawn subtree before ordering the explicit fork deletions.
  const forkIds = descendantsFirst(threadId, groupForks(threads, roots)).filter((id) => id !== threadId);
  const forks = await Promise.all(forkIds.map(async (id) => {
    const listed = threads.get(id);
    if (!listed) {
      throw new Error("Codex did not return details for a fork.");
    }
    return describeFork(listed, readDiscussion);
  }));
  const activeIds = affectedIds.filter((id) => threads.get(id)?.thread.status.type === "active");
  return { activeIds, affectedIds, forks, subtreeIds };
};

export { type ChatDeletionScope, chatDeletionScope };
