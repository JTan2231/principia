import { BrowserView, Utils } from "electrobun/main";
import type { Channel, DesktopRPC } from "#src/shared/rpc";
import type { Reply, RequestHandlers, RpcHost } from "./rpc-host";
import { chatActions, draftActions, imageActions, sessionActions } from "./chat-rpc";
import { maxIdentifierLength, maxSettingLength, text, validateChatDefaults, validateThread } from "./rpc-validation";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "#src/shared/ashtray";
import { chatLinkUrl } from "#src/shared/chat-link";
import { framebookActions } from "./framebook-actions";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";

const validateAction = (action: string, revision?: string): void => {
  switch (action) {
    case "refresh":
    case "submit":
    case "recover":
    case "merge":
    case "retry":
    case "cancel": {
      if (isDefined(revision)) {
        throw new Error("Only repair accepts a committed revision.");
      }
      break;
    }
    case "repair": {
      text(revision, "repair commit", maxSettingLength);
      if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(revision)) {
        throw new Error("Enter the full repair commit SHA.");
      }
      break;
    }
    default: {
      throw new Error("Select a CI action.");
    }
  }
};

const activityActions = (
  host: RpcHost,
): RequestHandlers<"closeTeleteActivity" | "openTeleteActivity" | "saveTeleteConfig"> => ({
  closeTeleteActivity: ({ subscriptionId }): void => {
    text(subscriptionId, "subscription ID", maxIdentifierLength);
    host.activity.unsubscribe(subscriptionId);
  },
  openTeleteActivity: ({ subscriptionId }): Awaited<Reply<"openTeleteActivity">> => {
    if (host.isClosing()) {
      throw new Error("Principia is closing.");
    }
    text(subscriptionId, "subscription ID", maxIdentifierLength);
    return host.activity.open(subscriptionId);
  },
  saveTeleteConfig: async (params): Reply<"saveTeleteConfig"> => {
    const saved = await host.editor.requests.saveTeleteConfig(params);
    host.activity.seedsChanged();
    return saved;
  },
});

const ciActions = (host: RpcHost): RequestHandlers<"getManagedCiOptions" | "listManagedCi" | "managedCiAction"> => ({
  getManagedCiOptions: async (params): Reply<"getManagedCiOptions"> => {
    text(params.projectId, "project ID", maxIdentifierLength);
    return host.managedCi.options(await host.codex().managedCiProjectPath(params.projectId));
  },
  listManagedCi: async () => host.managedCi.list(),
  managedCiAction: async (params): Reply<"managedCiAction"> => {
    if (host.isClosing()) {
      throw new Error("Principia is closing.");
    }
    validateThread(params);
    text(params.clientId, "implementation attempt ID", maxIdentifierLength);
    const { action, revision } = params;
    validateAction(action, revision);
    return host.managedCi.action(params);
  },
});

const reportActions = (
  host: RpcHost,
): RequestHandlers<"listJobReports" | "startJobReport" | "respondToJobReportApproval"> => ({
  listJobReports: async () => host.managedCi.jobReports.list(),
  respondToJobReportApproval: async (input): Reply<"respondToJobReportApproval"> => {
    validateThread(input);
    text(input.clientId, "implementation attempt ID", maxIdentifierLength);
    text(input.requestId, "report request ID", maxIdentifierLength);
    text(input.approvalId, "approval ID", maxIdentifierLength);
    if (typeof input.approve !== "boolean") {
      throw new TypeError("Select a response to the permission request.");
    }
    return host.managedCi.jobReports.respond(input);
  },
  startJobReport: async (input): Reply<"startJobReport"> => {
    validateThread(input);
    text(input.clientId, "implementation attempt ID", maxIdentifierLength);
    text(input.jobId, "job ID", maxIdentifierLength);
    return host.managedCi.jobReports.start(input);
  },
});

const settingActions = (
  host: RpcHost,
): RequestHandlers<"getAshtrayGuidelines" | "getNewChatDefaults" | "setAshtrayGuidelines" | "setNewChatDefaults"> => ({
  getAshtrayGuidelines: async (params): Reply<"getAshtrayGuidelines"> => {
    if (!isJsonObject(params)) {
      throw new Error("Select a project.");
    }
    text(params.projectId, "project ID", maxIdentifierLength);
    return host.guidelines.read(params.projectId);
  },
  getNewChatDefaults: async () => host.defaults.read(),
  setAshtrayGuidelines: async (params): Reply<"setAshtrayGuidelines"> => {
    if (host.isClosing()) {
      throw new Error("Principia is closing.");
    }
    if (!isJsonObject(params)) {
      throw new Error("Select a project.");
    }
    const { projectId, guidelines } = params;
    text(projectId, "project ID", maxIdentifierLength);
    if (typeof guidelines !== "string" || guidelines.length > ASHTRAY_GUIDELINES_MAX_LENGTH) {
      throw new Error("Use at most 65,536 characters for Ashtray guidelines.");
    }
    return host.guidelines.write(projectId, guidelines);
  },
  setNewChatDefaults: async (params): Reply<"setNewChatDefaults"> => {
    if (host.isClosing()) {
      throw new Error("Principia is closing.");
    }
    validateChatDefaults(params);
    return host.defaults.write(params);
  },
});

const projectInstructionActions = (host: RpcHost): RequestHandlers<"getProjectInstructions" | "setProjectInstructions"> => ({
  getProjectInstructions: async (params): Reply<"getProjectInstructions"> => {
    if (!isJsonObject(params)) {
      throw new Error("Select a project.");
    }
    text(params.projectId, "project ID", maxIdentifierLength);
    return host.instructions.read(params.projectId);
  },
  setProjectInstructions: async (params: unknown): Reply<"setProjectInstructions"> => {
    if (host.isClosing()) {
      throw new Error("Principia is closing.");
    }
    if (!isJsonObject(params)) {
      throw new Error("Select a project.");
    }
    const { markdown, mode, projectId } = params;
    text(projectId, "project ID", maxIdentifierLength);
    if ((mode !== "checkout" && mode !== "override") || typeof markdown !== "string") {
      throw new Error("Select an instruction mode and enter the project Markdown.");
    }
    await host.instructions.write(projectId, { markdown, mode });
  },
});

const navigationActions = (host: RpcHost): RequestHandlers<"addProjectFolder" | "listProjects" | "openChatLink" | "pickAttachments"> => ({
  addProjectFolder: async (): Reply<"addProjectFolder"> => {
    const client = host.codex();
    const paths = await Utils.openFileDialog({
      allowsMultipleSelection: false,
      canChooseDirectory: true,
      canChooseFiles: false,
    });
    const [path] = paths;
    if (typeof path === "string") {
      return client.addProjectFolder(path);
    }
    // oxlint-disable-next-line unicorn/no-null -- The folder picker returns null when the user cancels.
    return null;
  },
  listProjects: async () => host.codex().listProjects(),
  openChatLink: (params: { readonly url?: unknown } | null | undefined): void => {
    if (!params) {
      throw new Error("Enter a valid web link.");
    }
    const url = chatLinkUrl(params.url);
    if (!url) {
      throw new Error("Enter a valid web link.");
    }
    if (!Utils.openExternal(url)) {
      throw new Error("Could not open the default browser.");
    }
  },
  pickAttachments: async (): Reply<"pickAttachments"> => {
    const paths = await Utils.openFileDialog({
      allowedFileTypes: "png,jpg,jpeg,webp,gif,mp4,mov,m4v,webm",
      allowsMultipleSelection: true, canChooseDirectory: false, canChooseFiles: true,
    });
    return host.images.select(paths);
  },
});

const desktopRpc = (host: RpcHost, channel: Channel): ReturnType<typeof BrowserView.defineRPC<DesktopRPC>> =>
  BrowserView.defineRPC<DesktopRPC>({
    handlers: {
      requests: {
        copyMessageText: (params: unknown): void => {
          if (!isJsonObject(params) || typeof params.text !== "string") {
            throw new TypeError("Copy requires message text.");
          }
          // Electrobun's clipboard interface uses a null-terminated string.
          if (params.text.includes("\0")) {
            throw new Error("The text contains a null character.");
          }
          Utils.clipboardWriteText(params.text);
        },
        ...channel,
        ...framebookActions,
        ...chatActions(host),
        ...draftActions(host),
        ...imageActions(host),
        ...sessionActions(host),
        ...ciActions(host),
        ...reportActions(host),
        ...host.editor.requests,
        ...activityActions(host),
        ...settingActions(host),
        ...projectInstructionActions(host),
        ...navigationActions(host),
      },
    },
    maxRequestTime: Infinity,
  });

export { desktopRpc };
