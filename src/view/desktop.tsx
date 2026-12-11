import type { AppBridge, AppEvent, AppEventListener, DesktopRPC } from "#src/shared/rpc";
import { App } from "./app";
import { ClipboardBridge } from "./clipboard-bridge";
import type { DeepReadonly } from "#src/shared/readonly";
import { Electroview } from "electrobun/view";
import React from "react";
import { createRoot } from "react-dom/client";

const listeners = new Set<AppEventListener>();
const { rpc } = new Electroview({
  rpc: Electroview.defineRPC<DesktopRPC>({
    handlers: {
      messages: {
        appEvent: (event: DeepReadonly<AppEvent>) => {
          for (const listener of listeners) { listener(event); }
        },
      },
    },
    maxRequestTime: 60_000,
  }),
});
if (!rpc) { throw new Error("Electroview did not initialize its RPC connection."); }
const { request } = rpc;

const bridge: AppBridge = {
  // oxlint-disable-next-line eslint/no-undefined -- Electrobun takes an empty payload before the file picker timeout.
  addProjectFolder: async () => request.addProjectFolder(undefined, { maxRequestTime: Infinity }),
  approveAshtrayDraft: request.approveAshtrayDraft,
  branchChat: request.branchChat,
  cancelLogin: request.cancelLogin,
  cancelTeleteDryRun: request.cancelTeleteDryRun,
  closeTeleteActivity: request.closeTeleteActivity,
  copyMessageText: request.copyMessageText,
  deleteChat: async (params) => request.deleteChat(params, { maxRequestTime: Infinity }),
  getAshtrayGuidelines: request.getAshtrayGuidelines,
  getManagedCiOptions: request.getManagedCiOptions,
  getNewChatDefaults: request.getNewChatDefaults,
  getProjectInstructions: request.getProjectInstructions,
  getState: request.getState,
  listChats: request.listChats,
  listDraftDiscussions: request.listDraftDiscussions,
  listJobReports: request.listJobReports,
  listManagedCi: request.listManagedCi,
  listModels: request.listModels,
  listProjects: request.listProjects,
  listTeleteConfigs: request.listTeleteConfigs,
  loadTeleteConfig: request.loadTeleteConfig,
  login: request.login,
  logout: request.logout,
  managedCiAction: request.managedCiAction,
  openChatLink: request.openChatLink,
  openTeleteActivity: request.openTeleteActivity,
  previewChatDeletion: async (params) => request.previewChatDeletion(params, { maxRequestTime: Infinity }),
  readChat: request.readChat,
  readChatSummary: request.readChatSummary,
  readDraftTabStatus: request.readDraftTabStatus,
  readImage: request.readImage,
  readMarkdownImage: request.readMarkdownImage,
  reconnect: request.reconnect,
  renameChat: request.renameChat,
  respondToApproval: request.respondToApproval,
  respondToJobReportApproval: request.respondToJobReportApproval,
  retryAshtrayRevisionSave: request.retryAshtrayRevisionSave,
  retryAshtraySave: request.retryAshtraySave,
  revertChat: request.revertChat,
  reviseAshtrayDraft: request.reviseAshtrayDraft,
  saveTeleteConfig: request.saveTeleteConfig,
  send: request.send,
  setAshtrayGuidelines: request.setAshtrayGuidelines,
  setNewChatDefaults: request.setNewChatDefaults,
  setProjectInstructions: request.setProjectInstructions,
  stageImage: request.stageImage,
  startJobReport: request.startJobReport,
  startTeleteDryRun: request.startTeleteDryRun,
  stop: request.stop,
  stopAshtrayRevision: request.stopAshtrayRevision,
  subscribe(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};
const root = document.querySelector("#root");
if (!root) {
  throw new Error("The Principia view is missing its root element.");
}
createRoot(root).render(React.createElement(ClipboardBridge, { value: bridge.copyMessageText },
  React.createElement(App, { bridge })));
