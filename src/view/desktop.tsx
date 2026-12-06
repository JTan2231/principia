import type { AppBridge, AppEventListener, DesktopRPC } from "#src/shared/rpc";
import { App } from "./app";
import { Electroview } from "electrobun/view";
import React from "react";
import { createRoot } from "react-dom/client";

const listeners = new Set<AppEventListener>();
const { rpc } = new Electroview({ rpc: Electroview.defineRPC<DesktopRPC>({
  handlers: {
    messages: {
      appEvent: (event) => {
        for (const listener of listeners) listener(event);
      },
    },
  },
  maxRequestTime: 60_000,
}) });
if (!rpc) { throw new Error("Electroview did not initialize its RPC connection."); }
const { request } = rpc;

const bridge: AppBridge = {
  addProjectFolder: async () => request.addProjectFolder(undefined, { maxRequestTime: Infinity }),
  approveAshtrayDraft: request.approveAshtrayDraft,
  archiveChat: request.archiveChat,
  branchChat: request.branchChat,
  cancelLogin: request.cancelLogin,
  deleteChat: request.deleteChat,
  getAshtrayGuidelines: request.getAshtrayGuidelines,
  getManagedCiOptions: request.getManagedCiOptions,
  getNewChatDefaults: request.getNewChatDefaults,
  getState: request.getState,
  listChats: request.listChats,
  listManagedCi: request.listManagedCi,
  listModels: request.listModels,
  listProjects: request.listProjects,
  login: request.login,
  logout: request.logout,
  managedCiAction: request.managedCiAction,
  openChatLink: request.openChatLink,
  readChat: request.readChat,
  reconnect: request.reconnect,
  renameChat: request.renameChat,
  respondToApproval: request.respondToApproval,
  restoreChat: request.restoreChat,
  retryAshtrayRevisionSave: request.retryAshtrayRevisionSave,
  retryAshtraySave: request.retryAshtraySave,
  revertChat: request.revertChat,
  reviseAshtrayDraft: request.reviseAshtrayDraft,
  send: request.send,
  setAshtrayGuidelines: request.setAshtrayGuidelines,
  setNewChatDefaults: request.setNewChatDefaults,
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
createRoot(root).render(React.createElement(App, { bridge }));
