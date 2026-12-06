import Electrobun, { ApplicationMenu, BrowserView, BrowserWindow, Utils } from "electrobun/main";
import { VIEWS_FOLDER } from "electrobun/main/paths";
import { resolve } from "node:path";
import { CodexService } from "../codex/service";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "../shared/ashtray";
import { chatLinkUrl } from "../shared/chat-link";
import type { ManagedCiScope } from "../shared/managed-ci";
import type { AppEvent, AppState, DesktopRPC } from "../shared/rpc";
import { ashtrayChats } from "./ashtray-chats";
import { ashtrayGuidelines } from "./ashtray-guidelines";
import { chatPermissions } from "./chat-permissions";
import { ManagedCi } from "./managed-ci";
import { listTeleteConfigs, loadTeleteConfig, resolveTeleteConfig, saveTeleteConfig } from "./telete-configuration";
import { TeleteDryRuns, validateTeleteConfig } from "./telete-dry-run";
import { teleteRuntime } from "./telete-runtime";
import { newChatDefaults } from "./new-chat-defaults";
import { verifyCodexPackage } from "./pin";
import { isJsonObject, isMissingFile } from "./private-json";
import { prepareProfile } from "./profile";

const page = "views://main/index.html";
const defaults = newChatDefaults(Utils.paths.userData);
const guidelines = ashtrayGuidelines(Utils.paths.userData);
const bundledTelete = () => teleteRuntime(Utils.paths.userData, resolve(VIEWS_FOLDER, "../telete"));
const teleteSaves = new Set<Promise<unknown>>();
const teleteDryRuns = new TeleteDryRuns(bundledTelete, run => publish({ type: "teleteDryRunChanged", run }));
const managedCi = new ManagedCi(
  Utils.paths.userData,
  summary => publish({ type: "managedCiChanged", summary }),
  bundledTelete,
);
let startup: Promise<AppState> | undefined;
let service: CodexService | undefined;
let closing = false;
let canQuit = false;
let state: AppState = {
  connection: "connecting",
  account: "unknown",
  generations: {},
  error: null,
};

function initService(): Promise<AppState> {
  if (closing) return Promise.resolve(state);
  if (startup) return startup;
  publish({ type: "state", state: { ...state, connection: "connecting", error: null } });
  startup = (async () => {
    try {
      if (!service) {
        const binary = await verifyCodexPackage(resolve(VIEWS_FOLDER, "../codex"));
        // oxlint-disable-next-line typescript/no-unnecessary-condition -- The quit handler can run while package verification is pending.
        if (closing) return state;
        const profile = await prepareProfile(Utils.paths.userData);
        // oxlint-disable-next-line typescript/no-unnecessary-condition -- Profile setup also yields to the quit handler.
        if (closing) return state;
        service = new CodexService({
          binary,
          ...profile,
          ashtray: ashtrayChats(Utils.paths.userData),
          managedCi,
          readAshtrayGuidelines: () => guidelines.read(),
          chatPermissions: chatPermissions(Utils.paths.userData),
          openSignInUrl: (url) => {
            if (!Utils.openExternal(url)) throw new Error("Could not open the default browser.");
          },
        }, publish);
      }
      const next = await service.reconnect();
      publish({ type: "state", state: next });
    } catch (error) {
      publish({
        type: "state",
        state: {
          ...state,
          connection: "offline",
          error: isMissingFile(error)
            ? "The pinned Codex package is missing. Run bun run codex:prepare, then rebuild the app."
            : error instanceof Error ? error.message : "Could not start Codex.",
        },
      });
    }
    return state;
  })().finally(() => { startup = undefined; });
  return startup;
}

function codex(): CodexService {
  if (closing) throw new Error("Principia is closing.");
  if (!service || state.connection !== "ready") {
    throw new Error("Codex is disconnected. Reconnect and try again.");
  }
  return service;
}

function text(value: unknown, field: string, max: number): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`Enter a valid ${field}.`);
  }
}

function teleteProject(projectId: string) {
  text(projectId, "project ID", 128);
  return codex().managedCiProjectPath(projectId);
}

function teleteConfigSource(source: unknown): asserts source is string {
  if (typeof source !== "string") throw new TypeError("Enter a Telete configuration.");
}

function teleteRunId(id: unknown): asserts id is string {
  text(id, "dry run ID", 43);
  if (!/^[0-9]{1,10}(?:-[0-9]{1,10}){3}$/u.test(id)) {
    throw new Error("Select a valid dry run.");
  }
}

function validateThread({ threadId }: { threadId: string }) {
  text(threadId, "chat ID", 128);
}

function validatePage(cursor: string | undefined) {
  if (cursor !== undefined) text(cursor, "page cursor", 8192);
}

function validateCiScope(scope: unknown): asserts scope is ManagedCiScope | undefined {
  if (scope === undefined) return;
  if (!isJsonObject(scope)) throw new Error("Select a valid Telete workflow.");
  text(scope.id, "workflow ID", 128);
  text(scope.label, "workflow label", 256);
  text(scope.config, "configuration path", 4096);
  text(scope.fingerprint, "workflow fingerprint", 256);
  if (scope.endpoint !== "check" && scope.endpoint !== "installation" && scope.endpoint !== "deployment") {
    throw new Error("Select a workflow with a valid CI endpoint.");
  }
}

function validatePermissions(permissions: unknown) {
  if (permissions !== undefined && permissions !== "read-only" && permissions !== "ask" && permissions !== "full-access") {
    throw new Error("Select a permissions mode.");
  }
}

function validateChatType(type: unknown) {
  if (type !== undefined && type !== "chat" && type !== "ashtray") {
    throw new Error("Select a chat type.");
  }
}

function validateChatDefaults(params: unknown) {
  if (!isJsonObject(params)) throw new TypeError("Enter valid chat settings.");
  if (params.model !== undefined) text(params.model, "model", 256);
  if (params.effort !== undefined) text(params.effort, "reasoning effort", 64);
  validateChatType(params.type);
  validatePermissions(params.permissions);
}

function validateApprovalDecision(decision: unknown) {
  if (decision !== "accept" && decision !== "decline") throw new Error("Select an approval decision.");
}

function validateCellComments(value: unknown) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Enter at least one cell comment.");
  }
  let length = 0;
  const comments: unknown[] = value;
  for (const comment of comments) {
    if (!isJsonObject(comment) || !Array.isArray(comment.pair) || comment.pair.length !== 2 ||
        (comment.kind !== "addition" && comment.kind !== "modification" && comment.kind !== "removal")) {
      throw new Error("Select a valid draft cell.");
    }
    text(comment.layer, "layer", 64);
    text(comment.pair[0], "system", 64);
    text(comment.pair[1], "system", 64);
    text(comment.text, "cell comment", 65_536);
    length += comment.text.length;
    if (length > 65_536) throw new Error("Use at most 65,536 characters across all cell comments.");
  }
}

const rpc = BrowserView.defineRPC<DesktopRPC>({
  handlers: {
    requests: {
      getState: () => state,
      getNewChatDefaults: () => defaults.read(),
      setNewChatDefaults: (params) => {
        if (closing) throw new Error("Principia is closing.");
        validateChatDefaults(params);
        return defaults.write(params);
      },
      getAshtrayGuidelines: () => guidelines.read(),
      setAshtrayGuidelines: (params) => {
        if (closing) throw new Error("Principia is closing.");
        if (!isJsonObject(params) || typeof params.guidelines !== "string" ||
            params.guidelines.length > ASHTRAY_GUIDELINES_MAX_LENGTH) {
          throw new Error("Use at most 65,536 characters for Ashtray guidelines.");
        }
        return guidelines.write(params.guidelines);
      },
      reconnect: () => initService(),
      login: () => codex().login(),
      cancelLogin: () => codex().cancelLogin(),
      logout: () => codex().logout(),
      listModels: () => codex().listModels(),
      listProjects: () => codex().listProjects(),
      addProjectFolder: async () => {
        const client = codex();
        const paths = await Utils.openFileDialog({
          canChooseFiles: false,
          canChooseDirectory: true,
          allowsMultipleSelection: false,
        });
        const path = paths.at(0);
        return path === undefined ? null : client.addProjectFolder(path);
      },
      openChatLink: (params: { url?: unknown } | null | undefined) => {
        const url = chatLinkUrl(params?.url);
        if (!url) throw new Error("Enter a valid web link.");
        if (!Utils.openExternal(url)) throw new Error("Could not open the default browser.");
      },
      listChats: (params) => {
        if (typeof params.archived !== "boolean") throw new TypeError("Select a history list.");
        validatePage(params.cursor);
        return codex().listChats(params);
      },
      readChat: (params) => {
        validateThread(params);
        validatePage(params.cursor);
        return codex().readChat(params);
      },
      send: (params) => {
        if (params.clientId !== undefined) text(params.clientId, "message ID", 128);
        if (params.threadId !== undefined) validateThread({ threadId: params.threadId });
        if (params.projectId !== undefined) {
          text(params.projectId, "project ID", 128);
          if (params.threadId !== undefined) {
            throw new Error("Choose a project when starting a new chat.");
          }
        }
        if (params.model !== undefined) text(params.model, "model", 256);
        if (params.effort !== undefined) text(params.effort, "reasoning effort", 64);
        validatePermissions(params.permissions);
        validateChatType(params.type);
        text(params.text, "message", 65_536);
        return codex().send(params);
      },
      respondToApproval: (params) => {
        text(params.id, "approval ID", 128);
        validateApprovalDecision(params.decision);
        return codex().respondToApproval(params);
      },
      getManagedCiOptions: async (params) => {
        text(params.projectId, "project ID", 128);
        return managedCi.options(await codex().managedCiProjectPath(params.projectId));
      },
      listManagedCi: () => managedCi.list(),
      listTeleteConfigs: async ({ projectId }) => listTeleteConfigs(await teleteProject(projectId)),
      loadTeleteConfig: async ({ projectId, path }) => {
        text(path, "configuration path", 4096);
        return loadTeleteConfig(await teleteProject(projectId), path);
      },
      saveTeleteConfig: ({ projectId, path, source, version }) => {
        text(path, "configuration path", 4096);
        text(version, "configuration version", 128);
        teleteConfigSource(source);
        const save = teleteProject(projectId).then(cwd => saveTeleteConfig(cwd, { path, source, version },
          async (absolutePath, candidate) => validateTeleteConfig(await bundledTelete(), absolutePath, candidate)));
        teleteSaves.add(save);
        return save.finally(() => { teleteSaves.delete(save); });
      },
      startTeleteDryRun: ({ projectId, path, source, runId }) => {
        text(path, "configuration path", 4096);
        teleteConfigSource(source);
        teleteRunId(runId);
        teleteDryRuns.start(runId, source, async () => resolveTeleteConfig(await teleteProject(projectId), path, source));
      },
      cancelTeleteDryRun: ({ runId }) => {
        teleteRunId(runId);
        teleteDryRuns.cancel(runId);
      },
      managedCiAction: (params) => {
        if (closing) throw new Error("Principia is closing.");
        validateThread(params);
        text(params.clientId, "implementation attempt ID", 128);
        const { action, revision } = params;
        switch (action) {
          case "refresh": case "submit": case "recover": case "merge": case "retry": case "cancel":
            if (revision !== undefined) throw new Error("Only repair accepts a committed revision.");
            break;
          case "repair":
            text(revision, "repair commit", 64);
            if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(revision)) throw new Error("Enter the full repair commit SHA.");
            break;
          default:
            throw new Error("Select a CI action.");
        }
        return managedCi.action(params.threadId, params.clientId, action, revision);
      },
      approveAshtrayDraft: (params) => {
        validateThread(params);
        text(params.draftName, "draft name", 64);
        validatePermissions(params.permissions);
        validateCiScope(params.ciScope);
        if (params.comments !== undefined && (typeof params.comments !== "string" || params.comments.length > 65_536)) {
          throw new Error("Enter valid approval comments.");
        }
        return codex().approveAshtrayDraft(params);
      },
      reviseAshtrayDraft: (params) => {
        validateThread(params);
        text(params.draftName, "draft name", 64);
        validateCellComments(params.comments);
        return codex().reviseAshtrayDraft(params);
      },
      stopAshtrayRevision: (params) => {
        validateThread(params);
        return codex().stopAshtrayRevision(params);
      },
      retryAshtrayRevisionSave: (params) => {
        validateThread(params);
        return codex().retryAshtrayRevisionSave(params);
      },
      retryAshtraySave: (params) => {
        validateThread(params);
        return codex().retryAshtraySave(params);
      },
      stop: (params) => {
        validateThread(params);
        return codex().stop(params);
      },
      renameChat: (params) => {
        validateThread(params);
        text(params.name, "chat name", 256);
        return codex().renameChat({ ...params, name: params.name.trim() });
      },
      archiveChat: (params) => {
        validateThread(params);
        return codex().archiveChat(params);
      },
      restoreChat: (params) => {
        validateThread(params);
        return codex().restoreChat(params);
      },
      deleteChat: (params) => {
        validateThread(params);
        return codex().deleteChat(params);
      },
      branchChat: (params) => {
        validateThread(params);
        text(params.beforeTurnId, "turn ID", 128);
        return codex().branchChat(params);
      },
      revertChat: (params) => {
        validateThread(params);
        text(params.beforeTurnId, "turn ID", 128);
        return codex().revertChat(params);
      },
    },
  },
});

function publish(event: AppEvent) {
  if (event.type === "state") state = event.state;
  if (!closing) rpc.send.appEvent(event);
}

ApplicationMenu.setApplicationMenu([
  { label: "Principia", submenu: [{ role: "quit", accelerator: "q" }] },
  { label: "Edit", submenu: [
    { role: "undo" },
    { role: "redo" },
    { type: "separator" },
    { role: "cut" },
    { role: "copy" },
    { role: "paste" },
    { role: "selectAll" },
  ] },
  { label: "Window", submenu: [{ role: "close", accelerator: "w" }] },
]);

// oxlint-disable-next-line eslint/no-new -- Electrobun registers and retains the window when constructed.
new BrowserWindow({
  title: "Principia",
  url: page,
  frame: { width: 1120, height: 800 },
  navigationRules: JSON.stringify(["^*", page]),
  allowedProtocols: { views: true, appData: false },
  rpc,
});

Electrobun.events.on("before-quit", (event: ReturnType<typeof Electrobun.events.events.app.beforeQuit>) => {
  if (canQuit) return;
  event.response = { allow: false };
  if (closing) return;
  closing = true;
  managedCi.close();
  void (async () => {
    try {
      await Promise.allSettled([teleteDryRuns.close(), ...teleteSaves]);
      await service?.close();
    } finally {
      await Promise.all([defaults.flush(), guidelines.flush()]);
      canQuit = true;
      Utils.quit();
    }
  })();
});

managedCi.start();
void initService();
