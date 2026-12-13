import type { Reply, RequestHandlers, RpcHost } from "./rpc-host";
import { describeChat, describePage, recordChat, requireOwner } from "#devices/origins";
import {
  maxIdentifierLength,
  maxLabelLength,
  maxMessageLength,
  maxPathLength,
  maxSettingLength,
  text,
  validateApprovalDecision,
  validateChatDefaults,
  validateCiScope,
  validateConnectionComments,
  validatePage,
  validatePermissions,
  validateThread,
} from "./rpc-validation";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import { maxChatImages } from "#src/shared/image-limits";

const validateForkIds = (value: unknown): void => {
  if (!Array.isArray(value)) {
    throw new TypeError("Review the list of forks before you delete the chat.");
  }
  const ids: unknown[] = value;
  for (const id of ids) {
    text(id, "fork ID", maxIdentifierLength);
  }
};

type ChatAction = "branchChat" | "deleteChat" | "listChats" | "listDraftDiscussions" | "previewChatDeletion"
  | "readChat" | "readChatSummary" | "renameChat" | "revertChat" | "stop";

const branch: (host: RpcHost) => RequestHandlers<"branchChat">["branchChat"] = host => async params => {
  validateThread(params);
  text(params.beforeTurnId, "turn ID", maxIdentifierLength);
  await requireOwner(params.threadId);
  const result = await host.codex().branchChat(params);
  await recordChat(result.threadId);
  return result;
};

const chatActions = (host: RpcHost): RequestHandlers<ChatAction> => ({
  branchChat: branch(host),
  deleteChat: async (params): Reply<"deleteChat"> => {
    validateThread(params);
    validateForkIds(params.forkIds);
    return host.codex().deleteChat(params);
  },
  listChats: async (params): Reply<"listChats"> => {
    validatePage(params.cursor);
    const page = await host.codex().listChats(params);
    return { ...page, data: await Promise.all(page.data.map(describeChat)) };
  },
  listDraftDiscussions: async (params): Reply<"listDraftDiscussions"> => {
    validateThread(params);
    return host.codex().listDraftDiscussions(params);
  },
  previewChatDeletion: async (params): Reply<"previewChatDeletion"> => {
    validateThread(params);
    return host.codex().previewChatDeletion(params);
  },
  readChat: async (params): Reply<"readChat"> => {
    validateThread(params);
    validatePage(params.cursor);
    return describePage(await host.codex().readChat(params));
  },
  readChatSummary: async (params): Reply<"readChatSummary"> => {
    validateThread(params);
    return describeChat(await host.codex().readChatSummary(params));
  },
  renameChat: async (params): Reply<"renameChat"> => {
    validateThread(params);
    text(params.name, "chat name", maxLabelLength);
    return host.codex().renameChat({ name: params.name.trim(), threadId: params.threadId });
  },
  revertChat: async (params): Reply<"revertChat"> => {
    validateThread(params);
    text(params.beforeTurnId, "turn ID", maxIdentifierLength);
    return host.codex().revertChat(params);
  },
  stop: async (params): Reply<"stop"> => {
    validateThread(params);
    return host.codex().stop(params);
  },
});

const draftActions = (
  host: RpcHost,
): RequestHandlers<
  "approveAshtrayDraft" | "readDraftTabStatus" | "retryAshtrayRevisionSave" | "retryAshtraySave" | "reviseAshtrayDraft" | "stopAshtrayRevision"
> => ({
  approveAshtrayDraft: async (params): Reply<"approveAshtrayDraft"> => {
    validateThread(params);
    text(params.draftName, "draft name", maxSettingLength);
    validatePermissions(params.permissions);
    validateCiScope(params.ciScope);
    if (isDefined(params.connectionComments)) {
      validateConnectionComments(params.connectionComments);
    }
    if (isDefined(params.comments) && (typeof params.comments !== "string" || params.comments.length > maxMessageLength)) {
      throw new Error("Enter valid approval comments.");
    }
    await requireOwner(params.threadId);
    return host.codex().approveAshtrayDraft(params);
  },
  readDraftTabStatus: async (params): Reply<"readDraftTabStatus"> => {
    validateThread(params);
    return host.codex().readDraftTabStatus(params);
  },
  retryAshtrayRevisionSave: async (params): Reply<"retryAshtrayRevisionSave"> => {
    validateThread(params);
    return host.codex().retryAshtrayRevisionSave(params);
  },
  retryAshtraySave: async (params): Reply<"retryAshtraySave"> => {
    validateThread(params);
    return host.codex().retryAshtraySave(params);
  },
  reviseAshtrayDraft: async (params): Reply<"reviseAshtrayDraft"> => {
    validateThread(params);
    text(params.draftName, "draft name", maxSettingLength);
    validateConnectionComments(params.comments);
    await requireOwner(params.threadId);
    return host.codex().reviseAshtrayDraft(params);
  },
  stopAshtrayRevision: async (params): Reply<"stopAshtrayRevision"> => {
    validateThread(params);
    return host.codex().stopAshtrayRevision(params);
  },
});

const validateDestination = (params: { readonly projectId?: string; readonly threadId?: string }): void => {
  if (isDefined(params.threadId)) {
    validateThread({ threadId: params.threadId });
  }
  if (isDefined(params.projectId)) {
    text(params.projectId, "project ID", maxIdentifierLength);
    if (isDefined(params.threadId)) {
      throw new Error("Choose a project when starting a new chat.");
    }
  }
};

const validateMessage = (params: { readonly text: string; readonly images?: readonly unknown[] }): void => {
  if (isDefined(params.images) && (!Array.isArray(params.images) || params.images.length > maxChatImages)) {
    throw new Error(`Attach up to ${maxChatImages} attachments per message.`);
  }
  if ((params.images?.length ?? 0) > 0) {
    if (typeof params.text !== "string" || params.text.length > maxMessageLength) {
      throw new Error("Use at most 65,536 characters in a message.");
    }
  } else {
    text(params.text, "message", maxMessageLength);
  }
};

const validateDiscussion = ({ draftDiscussion, projectId, threadId, type }: Readonly<{
  draftDiscussion?: unknown;
  projectId?: string;
  threadId?: string;
  type?: string;
}>): void => {
  if (!isDefined(draftDiscussion)) {
    return;
  }
  if (!isJsonObject(draftDiscussion) || isDefined(projectId) || isDefined(threadId) || (isDefined(type) && type !== "chat")) {
    throw new Error("Select a saved Ashtray draft or observation before starting a discussion.");
  }
  text(draftDiscussion.threadId, "Ashtray chat ID", maxIdentifierLength);
};

const sessionActions = (
  host: RpcHost,
): RequestHandlers<"cancelLogin" | "getState" | "listModels" | "login" | "logout" | "reconnect" | "respondToApproval" | "send"> => ({
  cancelLogin: async () => host.codex().cancelLogin(),
  getState: () => host.state(),
  listModels: async () => host.codex().listModels(),
  login: async () => host.codex().login(),
  logout: async () => host.codex().logout(),
  reconnect: async () => host.initService(),
  respondToApproval: async (params): Reply<"respondToApproval"> => {
    text(params.id, "approval ID", maxIdentifierLength);
    validateApprovalDecision(params.decision);
    return host.codex().respondToApproval(params);
  },
  send: async (params): Reply<"send"> => {
    if (isDefined(params.clientId)) {
      text(params.clientId, "message ID", maxIdentifierLength);
    }
    validateDestination(params);
    validateChatDefaults(params);
    validateDiscussion(params);
    validateMessage(params);
    await requireOwner(params.threadId ?? params.draftDiscussion?.threadId);
    return host.codex().send(params);
  },
});

type MediaAction = "readImage" | "readMarkdownImage" | "stageImage" | "beginVideo" | "appendVideo" | "finishVideo" | "readVideo" | "releaseVideo" | "holdVideo";

const imageActions = (host: RpcHost): RequestHandlers<MediaAction> => ({
  appendVideo: async (params) => host.images.videos.append(params),
  beginVideo: async (params) => host.images.videos.begin(params),
  finishVideo: async (params) => host.images.finishVideo(params),
  holdVideo: ({ id }): void => { host.images.videos.hold(id); },
  readImage: async ({ id }) => host.images.read(id),
  readMarkdownImage: async (params): Reply<"readMarkdownImage"> => {
    validateThread(params);
    text(params.path, "image path", maxPathLength);
    return host.codex().readMarkdownImage(params);
  },
  readVideo: async (params) => host.images.videos.read(params),
  releaseVideo: async ({ id }) => host.images.videos.release(id),
  stageImage: async ({ dataUrl, name }) => host.images.stage(name, dataUrl),
});

export { chatActions, draftActions, imageActions, sessionActions };
