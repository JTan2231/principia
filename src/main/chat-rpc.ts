import type { RequestHandlers, RpcHost } from "./rpc-host";
import {
  maxIdentifierLength,
  maxLabelLength,
  maxMessageLength,
  maxSettingLength,
  text,
  validateApprovalDecision,
  validateCellComments,
  validateChatType,
  validateCiScope,
  validatePage,
  validatePermissions,
  validateThread,
} from "./rpc-validation";
import { isDefined } from "#src/shared/optional";

const chatActions = (
  host: RpcHost,
): RequestHandlers<
  "archiveChat" | "branchChat" | "deleteChat" | "listChats" | "readChat" | "renameChat" | "restoreChat" | "revertChat" | "stop"
> => ({
  archiveChat: async (params) => {
    validateThread(params);
    return host.codex().archiveChat(params);
  },
  branchChat: async (params) => {
    validateThread(params);
    text(params.beforeTurnId, "turn ID", maxIdentifierLength);
    return host.codex().branchChat(params);
  },
  deleteChat: async (params) => {
    validateThread(params);
    return host.codex().deleteChat(params);
  },
  listChats: async (params) => {
    if (typeof params.archived !== "boolean") {
      throw new TypeError("Select a history list.");
    }
    validatePage(params.cursor);
    return host.codex().listChats(params);
  },
  readChat: async (params) => {
    validateThread(params);
    validatePage(params.cursor);
    return host.codex().readChat(params);
  },
  renameChat: async (params) => {
    validateThread(params);
    text(params.name, "chat name", maxLabelLength);
    return host.codex().renameChat({ name: params.name.trim(), threadId: params.threadId });
  },
  restoreChat: async (params) => {
    validateThread(params);
    return host.codex().restoreChat(params);
  },
  revertChat: async (params) => {
    validateThread(params);
    text(params.beforeTurnId, "turn ID", maxIdentifierLength);
    return host.codex().revertChat(params);
  },
  stop: async (params) => {
    validateThread(params);
    return host.codex().stop(params);
  },
});

const draftActions = (
  host: RpcHost,
): RequestHandlers<
  "approveAshtrayDraft" | "retryAshtrayRevisionSave" | "retryAshtraySave" | "reviseAshtrayDraft" | "stopAshtrayRevision"
> => ({
  approveAshtrayDraft: async (params) => {
    validateThread(params);
    text(params.draftName, "draft name", maxSettingLength);
    validatePermissions(params.permissions);
    validateCiScope(params.ciScope);
    if (isDefined(params.comments) && (typeof params.comments !== "string" || params.comments.length > maxMessageLength)) {
      throw new Error("Enter valid approval comments.");
    }
    return host.codex().approveAshtrayDraft(params);
  },
  retryAshtrayRevisionSave: async (params) => {
    validateThread(params);
    return host.codex().retryAshtrayRevisionSave(params);
  },
  retryAshtraySave: async (params) => {
    validateThread(params);
    return host.codex().retryAshtraySave(params);
  },
  reviseAshtrayDraft: async (params) => {
    validateThread(params);
    text(params.draftName, "draft name", maxSettingLength);
    validateCellComments(params.comments);
    return host.codex().reviseAshtrayDraft(params);
  },
  stopAshtrayRevision: async (params) => {
    validateThread(params);
    return host.codex().stopAshtrayRevision(params);
  },
});

const sessionActions = (
  host: RpcHost,
): RequestHandlers<"cancelLogin" | "getState" | "listModels" | "login" | "logout" | "reconnect" | "respondToApproval" | "send"> => ({
  cancelLogin: async () => host.codex().cancelLogin(),
  getState: () => host.state(),
  listModels: async () => host.codex().listModels(),
  login: async () => host.codex().login(),
  logout: async () => host.codex().logout(),
  reconnect: async () => host.initService(),
  respondToApproval: async (params) => {
    text(params.id, "approval ID", maxIdentifierLength);
    validateApprovalDecision(params.decision);
    return host.codex().respondToApproval(params);
  },
  send: async (params) => {
    if (isDefined(params.clientId)) {
      text(params.clientId, "message ID", maxIdentifierLength);
    }
    if (isDefined(params.threadId)) {
      validateThread({ threadId: params.threadId });
    }
    if (isDefined(params.projectId)) {
      text(params.projectId, "project ID", maxIdentifierLength);
      if (isDefined(params.threadId)) {
        throw new Error("Choose a project when starting a new chat.");
      }
    }
    if (isDefined(params.model)) {
      text(params.model, "model", maxLabelLength);
    }
    if (isDefined(params.effort)) {
      text(params.effort, "reasoning effort", maxSettingLength);
    }
    validatePermissions(params.permissions);
    validateChatType(params.type);
    text(params.text, "message", maxMessageLength);
    return host.codex().send(params);
  },
});

export { chatActions, draftActions, sessionActions };
