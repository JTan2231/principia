import type { ChatDeletionResult } from "#src/shared/rpc";
import type { ChatDeletionScope } from "./chat-deletion";
import type { ChatHistory } from "./chat-history";
import type { CodexSession } from "./service-session";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Params } from "./service-types";
import { errorMessage } from "./turn-submission";

type Cleanup = Readonly<Pick<ChatHistory, "deleteChat">>;
type DeletionSession = Readonly<Pick<CodexSession, "deleteChats">> & {
  readonly history: Cleanup & Readonly<Pick<ChatHistory, "deletionScope">>;
};

const deletionError = (error: unknown): string => {
  const message = errorMessage(error);
  if (message.includes("forked history still references it")) {
    return "Codex found another chat that still uses this history. Review the list again before you retry.";
  }
  return message;
};

const deleteScope = async (
  history: Cleanup,
  threadId: string,
  scope: DeepReadonly<Pick<ChatDeletionScope, "forks" | "subtreeIds">>,
): Promise<ChatDeletionResult> => {
  const deletedIds: string[] = [];
  for (const id of [...scope.forks.map((fork) => fork.id), threadId]) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Codex requires each dependent fork to be removed before its source.
      const deleted = await history.deleteChat(id, scope.subtreeIds.get(id));
      deletedIds.push(...deleted.deletedIds);
      if (typeof deleted.error === "string") { return { deletedIds, error: deleted.error }; }
    } catch (error) {
      return { deletedIds, error: deletionError(error) };
    }
  }
  return { deletedIds };
};

const deleteConfirmedChats = async (
  session: DeletionSession,
  { threadId, forkIds }: Params<"deleteChat">,
): Promise<ChatDeletionResult> => {
  const { history } = session;
  const confirmedIds = new Set(forkIds);
  const explicitIds = new Set([threadId, ...confirmedIds]);
  return session.deleteChats([...explicitIds], async () => {
    const scope = await history.deletionScope(threadId);
    if (scope.forks.length !== confirmedIds.size || scope.forks.some(({ id }) => !confirmedIds.has(id))) {
      return { deletedIds: [], preview: { forks: scope.forks } };
    }
    if (scope.activeIds.length > 0) {
      throw new Error("Wait for the active chats to finish before deleting them.");
    }
    const subagentIds = scope.affectedIds.filter((id) => !explicitIds.has(id));
    return session.deleteChats(subagentIds, async () => deleteScope(history, threadId, scope));
  });
};

export { deleteConfirmedChats };
