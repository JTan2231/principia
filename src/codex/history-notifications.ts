import type { Options } from "./turn-event-options";
import { hasText } from "#src/shared/text";
import { isObject } from "./rpc-requests";
import { optional } from "./protocol-fields";

const notificationThread = (params: Readonly<Record<string, unknown>>): string | undefined => {
  if (typeof params.threadId === "string") {
    return params.threadId;
  }
  if (isObject(params.thread) && typeof params.thread.id === "string") {
    return params.thread.id;
  }
  return optional();
};

const HISTORY_NOTIFICATIONS = new Set(["thread/name/updated", "thread/archived", "thread/unarchived", "thread/deleted", "thread/reverted"]);

class HistoryNotifications {
  private readonly options: Options;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service owns live session state.
  public constructor(options: Options) {
    this.options = options;
  }

  public receive(method: string, params: Readonly<Record<string, unknown>>): boolean {
    const { options } = this;
    if (method === "thread/closed" && typeof params.threadId === "string") {
      options.conversation.fresh.delete(params.threadId);
      return true;
    }
    if (method === "project/changed") {
      options.emit({ type: "projectsChanged" });
      return true;
    }
    return this.chatChanged(method, params);
  }

  private chatChanged(method: string, params: Readonly<Record<string, unknown>>): boolean {
    if (
      method === "thread/project/updated" &&
      typeof params.threadId === "string" &&
      (typeof params.projectId === "string" || params.projectId === null)
    ) {
      this.updateThreadProject(params.threadId, params.projectId);
      return true;
    }
    if (!HISTORY_NOTIFICATIONS.has(method)) {
      return false;
    }
    const threadId = notificationThread(params);
    this.cancelNaming(method, threadId, params.threadName);
    this.updateHistory(method, threadId);
    return true;
  }

  private cancelNaming(method: string, threadId: string | undefined, name: unknown): void {
    if (hasText(threadId) && method !== "thread/unarchived") {
      if (method === "thread/name/updated" && typeof name === "string") {
        this.options.cancelNaming(threadId, name);
      } else {
        this.options.cancelNaming(threadId);
      }
    }
  }

  private updateHistory(method: string, threadId: string | undefined): void {
    const { options } = this;
    if (hasText(threadId) && method === "thread/deleted") {
      options.conversation.fresh.delete(threadId);
      options.conversation.removeGeneration(threadId);
      options.emit({ threadId, type: "chatDeleted" });
    } else if (hasText(threadId) && method === "thread/archived") {
      this.removeChat(threadId);
    }
    if (hasText(threadId) && (method === "thread/deleted" || method === "thread/reverted")) {
      options.ashtrayApprovals.forget(threadId);
    }
    options.conversation.historyChanged(threadId);
  }

  private updateThreadProject(threadId: string, projectId: string | null): void {
    const { options } = this;
    const fresh = options.conversation.fresh.get(threadId);
    if (fresh) {
      fresh.chat = { ...fresh.chat, projectId };
    }
    const current = options.conversation.findGeneration(threadId);
    if (current?.[1].chat) {
      options.conversation.patchGeneration(current[0], { chat: { ...current[1].chat, projectId } });
    }
    options.conversation.historyChanged(threadId);
  }

  private removeChat(threadId: string): void {
    const { conversation } = this.options;
    conversation.fresh.delete(threadId);
    const current = conversation.findGeneration(threadId);
    if (current?.[1].chat) {
      conversation.patchGeneration(current[0], { chat: optional() });
    }
  }
}

export { HistoryNotifications };
