import { Electroview } from "electrobun/view";
import { createRoot } from "react-dom/client";
import type { AppBridge, AppEventListener, DesktopRPC } from "../shared/rpc";
import App from "./App";

const listeners = new Set<AppEventListener>();
const rpc = Electroview.defineRPC<DesktopRPC>({
  maxRequestTime: 60_000,
  handlers: {
    messages: {
      appEvent: (event) => {
        for (const listener of listeners) listener(event);
      },
    },
  },
});
// oxlint-disable-next-line eslint/no-new -- Construction connects RPC to the webview.
new Electroview({ rpc });

const bridge: AppBridge = {
  getState: () => rpc.request.getState(),
  getNewChatDefaults: () => rpc.request.getNewChatDefaults(),
  setNewChatDefaults: (defaults) => rpc.request.setNewChatDefaults(defaults),
  getAshtrayGuidelines: () => rpc.request.getAshtrayGuidelines(),
  setAshtrayGuidelines: (params) => rpc.request.setAshtrayGuidelines(params),
  reconnect: () => rpc.request.reconnect(),
  login: () => rpc.request.login(),
  cancelLogin: () => rpc.request.cancelLogin(),
  logout: () => rpc.request.logout(),
  listModels: () => rpc.request.listModels(),
  listProjects: () => rpc.request.listProjects(),
  addProjectFolder: () => rpc.request.addProjectFolder(undefined, { maxRequestTime: Infinity }),
  openChatLink: (params) => rpc.request.openChatLink(params),
  listChats: (params) => rpc.request.listChats(params),
  readChat: (params) => rpc.request.readChat(params),
  send: (params) => rpc.request.send(params),
  respondToApproval: (params) => rpc.request.respondToApproval(params),
  retryAshtraySave: (params) => rpc.request.retryAshtraySave(params),
  getManagedCiOptions: (params) => rpc.request.getManagedCiOptions(params),
  listManagedCi: () => rpc.request.listManagedCi(),
  listTeleteConfigs: (params) => rpc.request.listTeleteConfigs(params),
  loadTeleteConfig: (params) => rpc.request.loadTeleteConfig(params),
  saveTeleteConfig: (params) => rpc.request.saveTeleteConfig(params),
  startTeleteDryRun: (params) => rpc.request.startTeleteDryRun(params),
  cancelTeleteDryRun: (params) => rpc.request.cancelTeleteDryRun(params),
  managedCiAction: (params) => rpc.request.managedCiAction(params),
  approveAshtrayDraft: (params) => rpc.request.approveAshtrayDraft(params),
  reviseAshtrayDraft: (params) => rpc.request.reviseAshtrayDraft(params),
  stopAshtrayRevision: (params) => rpc.request.stopAshtrayRevision(params),
  retryAshtrayRevisionSave: (params) => rpc.request.retryAshtrayRevisionSave(params),
  stop: (params) => rpc.request.stop(params),
  renameChat: (params) => rpc.request.renameChat(params),
  archiveChat: (params) => rpc.request.archiveChat(params),
  restoreChat: (params) => rpc.request.restoreChat(params),
  deleteChat: (params) => rpc.request.deleteChat(params),
  branchChat: (params) => rpc.request.branchChat(params),
  revertChat: (params) => rpc.request.revertChat(params),
  subscribe(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

const root = globalThis.document.querySelector("#root");
if (root === null) {
  throw new Error("The Principia view is missing its root element.");
}
createRoot(root).render(<App bridge={bridge} />);
