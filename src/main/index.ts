/* oxlint-disable import/max-dependencies -- The desktop entry point owns the lifetime of local and network services. */
import type { AppEvent, AppState, ProjectFolder } from "#src/shared/rpc";
import { ChatImages, codexDirectory, connectService, startupError } from "./desktop-startup";
import Electrobun, { BrowserWindow, Utils } from "electrobun/main";
import { hasFramebookEditors, installFramebookMenu } from "./framebook-actions";
import type { CodexService } from "#src/codex/service";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteDashboard } from "./telete-dashboard";
import { VIEWS_FOLDER } from "electrobun/main/paths";
import { ashtrayGuidelines } from "./ashtray-guidelines";
import { desktopDirectory } from "#devices/directory";
import { desktopRpc } from "./desktop-rpc";
import { desktopTelete } from "./desktop-telete";
import { deviceEvents } from "#devices/events";
import { newChatDefaults } from "./new-chat-defaults";
import nodePath from "node:path";
import { projectInstructions } from "./project-instructions";

const page = "views://main/index.html";
const images = new ChatImages(codexDirectory(Utils.paths.userData));
const defaults = newChatDefaults(Utils.paths.userData);
const guidelines = ashtrayGuidelines(Utils.paths.userData);
const instructions = projectInstructions(Utils.paths.userData);
const session: { startup?: Promise<AppState>; service?: CodexService } = {};
let closing = false;
let canQuit = false;
let state: AppState = {
  account: "unknown",
  connection: "connecting",
  // oxlint-disable-next-line unicorn/no-null -- AppState uses null until there is a connection error.
  error: null,
  generations: {},
};

const connection: { activity?: TeleteDashboard; rpc?: ReturnType<typeof desktopRpc> } = {};
const events = deviceEvents();
const observeState = (event: DeepReadonly<AppEvent>): void => {
  if (event.type === "state") {
    const wasConnected = state.connection;
    ({ state } = event);
    if (wasConnected !== state.connection) {
      connection.activity?.codexChanged();
      connection.activity?.seedsChanged();
    }
  }
  if (event.type === "projectsChanged") {
    connection.activity?.seedsChanged();
  }
};
const publish = (event: DeepReadonly<AppEvent>): void => {
  events.observe(event);
  observeState(event);
  if (!closing && connection.rpc) {
    connection.rpc.send.appEvent(event);
  }
};

const codex = (): CodexService => {
  if (closing) {
    throw new Error("Principia is closing.");
  }
  if (!session.service || state.connection !== "ready") {
    throw new Error("Codex is disconnected. Reconnect and try again.");
  }
  return session.service;
};

const { activity, closeActivity, editor, managedCi, owner, teleteBinary } = desktopTelete({
  bundledDirectory: nodePath.resolve(VIEWS_FOLDER, "../telete"),
  codex: () => {
    const jobs = session.service?.activeJobs() ?? { turns: [] };
    if (state.connection === "connecting") { return { ...jobs, connecting: true }; }
    if (state.connection === "offline") {
      return { ...jobs, error: state.error ?? "Codex App Server is offline." };
    }
    return jobs;
  },
  dataDirectory: Utils.paths.userData,
  project: async (id): Promise<string> => codex().managedCiProjectPath(id),
  projects: async (): Promise<ProjectFolder[]> => codex().listProjects(),
  publish,
  reportCodex: codex,
});
connection.activity = activity;
const startup = {
  appDirectory: nodePath.resolve(VIEWS_FOLDER, ".."),
  binaryDirectory: nodePath.resolve(VIEWS_FOLDER, "../codex"),
  dataDirectory: Utils.paths.userData,
  host: { guidelines, images, instructions, isClosing: (): boolean => closing },
  managedCi,
  onJobsChanged: (): void => { activity.codexChanged(); },
  openSignInUrl: (url: string): void => {
    if (!Utils.openExternal(url)) {
      throw new Error("Could not open the default browser.");
    }
  },
  owner,
  publish,
  teleteBinDir: async (): Promise<string> => nodePath.dirname(await teleteBinary()),
};

const reconnectService = async (): Promise<AppState> => {
  try {
    session.service ??= await connectService(startup);
    if (session.service) {
      publish({ state: await session.service.reconnect(), type: "state" });
    }
  } catch (error) {
    publish({ state: { ...state, connection: "offline", error: startupError(error) }, type: "state" });
  }
  return state;
};

const startOnce = async (): Promise<AppState> => {
  try {
    return await reconnectService();
  } finally {
    delete session.startup;
  }
};

// oxlint-disable-next-line typescript/promise-function-async -- Concurrent reconnects share the startup promise.
const initService = (): Promise<AppState> => {
  if (closing) {
    return Promise.resolve(state);
  }
  if (!session.startup) {
    // oxlint-disable-next-line unicorn/no-null -- AppState uses null to clear the error for the renderer.
    publish({ state: { ...state, connection: "connecting", error: null }, type: "state" });
    session.startup = startOnce();
  }
  return session.startup;
};

const host = {
  activity,
  codex,
  defaults,
  editor,
  guidelines,
  images,
  initService,
  instructions,
  isClosing: (): boolean => closing,
  managedCi,
  state: (): AppState => state,
};
const devices = desktopDirectory(Utils.paths.userData, owner, {
  events, rpc: host, workspace: nodePath.join(Utils.paths.userData, "workspace"),
});
const rpc = desktopRpc(host, devices.channel);
connection.rpc = rpc;

installFramebookMenu((id, command) => { rpc.send.framebookCommand({ command, id }); });

// oxlint-disable-next-line no-new -- Electrobun registers this window and manages its lifetime.
new BrowserWindow({
  allowedProtocols: { appData: false, views: true },
  frame: { height: 800, width: 1120 },
  navigationRules: JSON.stringify(["^*", page, "views://framebook/index.html"]),
  rpc,
  title: "Principia",
  url: page,
});

type WindowClose = ReturnType<typeof Electrobun.events.events.window.willClose>;
type AppQuit = ReturnType<typeof Electrobun.events.events.app.beforeQuit>;
let checkingEditors = false;
const closeServices = async (): Promise<void> => {
  closing = true;
  managedCi.stop();
  const first = await Promise.allSettled([devices.close(), closeActivity(), editor.close(), managedCi.jobReports.close(), session.startup]);
  // Chat deletion can still call Managed CI until the Codex session has drained.
  const sessionClosed = await Promise.allSettled([session.service?.close()]);
  const last = await Promise.allSettled([managedCi.close(), defaults.close(), guidelines.close(), instructions.close(), images.close()]);
  for (const result of [...first, ...sessionClosed, ...last]) {
    if (result.status === "rejected") { process.stderr.write(`Could not finish shutdown: ${String(result.reason)}\n`); }
  }
  canQuit = true;
  Utils.quit();
};

const shutdown = async (): Promise<void> => {
  checkingEditors = true;
  try {
    if (hasFramebookEditors() && !await rpc.request.confirmFramebookClose()) { return; }
  } catch {
    // Keep the window open if the renderer cannot confirm all the saves.
    return;
  } finally {
    checkingEditors = false;
  }
  await closeServices();
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Electrobun reads the quit decision from event.response.
const requestClose = (event: AppQuit | WindowClose): void => {
  if (canQuit) { return; }
  event.response = { allow: false };
  if (!closing && !checkingEditors) { void shutdown(); }
};
Electrobun.events.on("will-close", requestClose);
Electrobun.events.on("before-quit", requestClose);

managedCi.start();
activity.start();
void initService();
