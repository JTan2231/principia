import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { RequestId } from "../generated/RequestId";
import type { LoginAccountParams } from "../generated/v2/LoginAccountParams";
import type { SandboxPolicy } from "../generated/v2/SandboxPolicy";
import type { UserInput } from "../generated/v2/UserInput";
import type { Methods } from "../transport";

type Item = { id: string; type: string; content?: UserInput[]; text?: string; clientId?: string | null; phase?: string };
type Turn = { id: string; items: Item[]; status: string; error: null; outputSchema?: StartTurnParams["outputSchema"] };
type Thread = {
  id: string;
  name: string | null;
  preview: string;
  updatedAt: number;
  historyMode: string;
  model: string;
  cwd: string;
  projectId: string | null;
  reasoningEffort?: string | null;
  archived: boolean;
  turns: Turn[];
  status: { type: "idle" | "active" };
  drafting?: boolean;
  ephemeral?: boolean;
  forkedFromId?: string;
};
type Project = { id: string; name: string; roots: { path: string }[]; idempotencyKey: string };
export type Stored = { account: "chatgpt" | "apiKey" | null; threads: Record<string, Thread>; projects: Project[] };

type SandboxRequest = SandboxPolicy extends infer Policy
  ? Policy extends { networkAccess: boolean }
    ? Omit<Policy, "networkAccess"> & { networkAccess?: boolean }
    : Policy
  : never;

type StartTurnParams = Omit<Methods["turn/start"][0], "sandboxPolicy"> & { sandboxPolicy?: SandboxRequest | null };

type Request = {
  [Method in keyof Methods]: {
    id: RequestId;
    method: Method;
    params: Method extends "account/login/start"
      ? LoginAccountParams
      : Method extends "turn/start"
        ? StartTurnParams
        : Methods[Method][0];
    result?: undefined;
    error?: undefined;
  };
}[keyof Methods] | {
  id?: RequestId;
  method?: "initialized";
  params?: undefined;
  result?: { decision?: string };
  error?: { code?: number };
};

const codexHome = process.env.CODEX_HOME;
if (codexHome === undefined) throw new Error("The fixture requires CODEX_HOME.");
const path = join(codexHome, "fake-server.json");
const state: Stored = { account: null, threads: {}, projects: [] };
try {
  const saved: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof saved !== "object" || saved === null) throw new Error("Invalid fixture state.");
  Object.assign(state, saved);
  // The snapshot keeps revision turns for test assertions. A new server cannot resume them.
  state.threads = Object.fromEntries(Object.entries(state.threads).filter(([, thread]) => thread.ephemeral !== true));
} catch (error) {
  if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
}
const save = () => writeFileSync(path, JSON.stringify(state));
const write = (message: object) => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};
const notify = (method: string, params: object) => write({ method, params });
const newThread = (cwd: string, projectId: string | null, model = "test-default"): Thread => ({
  id: crypto.randomUUID(), name: null, preview: "", updatedAt: Date.now() / 1000,
  historyMode: "paginated", model, cwd, projectId, archived: false, turns: [], status: { type: "idle" },
});
let initialized = false;
let verifyClientResponses = new Set<number>();
const approvalDecisions = new Map([[9, "accept"], [10, "decline"]]);
const expectedEfforts = new Map([
  ["start with selected effort", "ultra"],
  ["adjust effort", "max"],
  ["switch model", "medium"],
]);
let finishReviewedTurn: (() => void) | undefined;
let startWaitingTurn: (() => void) | undefined;
let pendingLogin: string | null = null;

function finishLogin(loginId: string, error: string | null) {
  pendingLogin = null;
  notify("account/login/completed", { loginId, success: error === null, error, onboardingEntrypoint: null });
}

const browser = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    const loginId = url.searchParams.get("state");
    if (url.pathname !== "/auth/callback" || !loginId || loginId !== pendingLogin) {
      return new Response("No pending sign-in", { status: 410 });
    }
    const error = url.searchParams.get("error");
    if (!error) {
      state.account = "chatgpt";
      save();
    }
    finishLogin(loginId, error);
    if (!error) notify("account/updated", { authMode: "chatgpt", planType: "plus", reason: null });
    return new Response("Sign-in response received");
  },
});

function startTurn(params: StartTurnParams, reply: (result: object) => void, reject: (message: string) => void) {
  const thread = state.threads[params.threadId];
  const input = params.input.at(0);
  if (input?.type !== "text") {
    reject("Expected text in turn/start");
    return;
  }
  const { text } = input;
  const disconnectDraft = text.startsWith("ashtray disconnect after save");
  const fullAccessDraft = text.startsWith("ashtray disconnect after save with full access");
  const implementation = text.startsWith("Implement the approved Ashtray draft.");
  const reviewing = text === "ashtray review fixture";
  const revising = text.startsWith("Revise the Ashtray draft using the cell comments below.");
  const project = state.projects.find(candidate => candidate.id === thread.projectId);
  const expectedCwd = project?.roots[0]?.path ?? (revising && codexHome ? realpathSync(codexHome) : codexHome);
  if (thread.cwd !== expectedCwd || params.cwd !== undefined) {
    reject("Unexpected working directory in turn/start");
    return;
  }
  const expectedEffort = fullAccessDraft || reviewing || revising ? "ultra" : expectedEfforts.get(text);
  const settings = params.collaborationMode?.settings;
  if (implementation
    ? params.collaborationMode?.mode !== "default" || settings?.reasoning_effort !== "ultra" ||
      settings.model !== "test-other" || settings.developer_instructions?.includes("Implement the approved Ashtray draft") !== true
    : params.effort !== expectedEffort) {
    reject("Unexpected reasoning effort in turn/start");
    return;
  }
  const review = text === "review changes";
  const ask = review || text === "work in project";
  const sandbox = params.sandboxPolicy;
  const sandboxMatches = text === "use full access" || fullAccessDraft || implementation
    ? sandbox?.type === "dangerFullAccess"
    : ask
      ? sandbox?.type === "workspaceWrite" && sandbox.writableRoots.length === 1 &&
        sandbox.writableRoots[0] === expectedCwd && sandbox.networkAccess === false
      : sandbox?.type === "readOnly" && sandbox.networkAccess === false;
  if (!sandboxMatches || params.approvalPolicy !== (ask ? "on-request" : "never") ||
      params.approvalsReviewer !== (ask ? "user" : undefined)) {
    reject("Unexpected permissions in turn/start");
    return;
  }
  const drafting = text === "ashtray fixture" || text === "ashtray interrupted" || disconnectDraft || reviewing || revising;
  const schema = params.outputSchema;
  if ((drafting || implementation) !== Boolean(thread.drafting) || (drafting
    ? typeof schema !== "object" || schema === null || Array.isArray(schema) ||
      schema.type !== "object" || schema.additionalProperties !== false
    : schema !== undefined)) {
    reject("Unexpected Ashtray output schema");
    return;
  }
  if (revising && (thread.ephemeral !== true || !thread.forkedFromId || thread.model !== "test-other" ||
      thread.turns.length !== 1 || thread.turns[0].status !== "completed")) {
    reject("Expected a fresh ephemeral fork of the completed Ashtray draft");
    return;
  }
  thread.model = settings?.model ?? params.model ?? thread.model;
  thread.reasoningEffort = settings?.reasoning_effort ?? params.effort ?? thread.reasoningEffort;
  const user: Item = { id: crypto.randomUUID(), type: "userMessage", clientId: params.clientUserMessageId, content: params.input };
  const revisionName = text.includes("Second revision marker") ? "fixture-second" : "fixture-first";
  const draftOutput = reviewing || revising ? {
    name: revising ? revisionName : "fixture",
    systems: ["cli", "store"],
    layers: ["application", "storage"],
    changes: [{
      pair: ["cli", "store"], kind: "addition", layer: "storage",
      text: revising ? `Save preferences (${revisionName}).` : "Save preferences.", references: "",
    }],
  } : { name: "fixture", systems: [], layers: ["application"], changes: [] };
  const assistant: Item = drafting ? {
    id: crypto.randomUUID(), type: "agentMessage", phase: "final_answer",
    text: JSON.stringify(draftOutput),
  } : { id: crypto.randomUUID(), type: "agentMessage", text: "Final 🟢" };
  const turn: Turn = { id: crypto.randomUUID(), items: [user], status: "inProgress", error: null, outputSchema: schema };
  const { id: threadId } = thread;
  const addTurn = () => {
    thread.turns.push(turn);
    if (!thread.preview) thread.preview = text;
  };
  const announceTurn = () => {
    notify("turn/started", { threadId, turn: { ...turn, items: [] } });
    notify("item/completed", { threadId, turnId: turn.id, item: user });
  };
  if (text === "wait for another chat") {
    startWaitingTurn = () => {
      addTurn();
      announceTurn();
      thread.status.type = "active";
      reply({ turn });
    };
    return;
  }
  addTurn();
  if (text === "disconnect after save" || disconnectDraft) {
    turn.items.push(assistant);
    turn.status = "completed";
    save();
    process.exit(4);
  }
  announceTurn();
  if (implementation) {
    const commentary: Item = {
      id: crypto.randomUUID(), type: "agentMessage", phase: "commentary", text: "Checking the proposed changes.",
    };
    turn.items.push(commentary);
    notify("item/completed", { threadId, turnId: turn.id, item: commentary });
    const command = { id: crypto.randomUUID(), type: "commandExecution", command: "pwd", cwd: expectedCwd };
    notify("item/started", { threadId, turnId: turn.id, item: { ...command, status: "inProgress" } });
    const completed = { ...command, status: "completed", exitCode: 0 };
    turn.items.push(completed);
    notify("item/completed", { threadId, turnId: turn.id, item: completed });
  }
  if (text === "keep running" || text === "ashtray interrupted" || (revising && text.includes("Hold revision marker"))) {
    thread.status.type = "active";
    if (revising) save();
    reply({ turn });
    startWaitingTurn?.();
    startWaitingTurn = undefined;
    return;
  }
  if (review) {
    thread.status.type = "active";
    const childId = crypto.randomUUID();
    finishReviewedTurn = () => {
      thread.status.type = "idle";
      turn.status = "completed";
      turn.items.push(assistant);
      save();
      notify("turn/completed", { threadId, turn });
    };
    write({ id: 9, method: "item/commandExecution/requestApproval", params: {
      kind: "command", threadId, turnId: turn.id, itemId: "command-item",
      command: "pwd", cwd: codexHome, reason: "Run the command", startedAtMs: Date.now(), environmentId: null,
    } });
    notify("turn/started", { threadId: childId, turn: { ...turn, id: "child-turn", rootTurnId: turn.id } });
    notify("item/started", { threadId: childId, turnId: "child-turn", item: {
      id: "file-item", type: "fileChange", status: "inProgress",
      changes: [{ path: "note.txt", kind: { type: "add" }, diff: "Hello" }],
    } });
    write({ id: 10, method: "item/fileChange/requestApproval", params: {
      threadId: childId, turnId: "child-turn", itemId: "file-item", reason: "Write the file", startedAtMs: Date.now(),
    } });
    reply({ turn });
    return;
  }
  verifyClientResponses = new Set([7, 8]);
  write({ id: 7, method: "item/commandExecution/requestApproval", params: {} });
  write({ id: 8, method: "unknown/request", params: {} });
  const delta = Buffer.from(`${JSON.stringify({ method: "item/agentMessage/delta", params: {
    threadId, turnId: turn.id, itemId: assistant.id, delta: "Streaming 🟢",
  } })}\n`);
  process.stdout.write(delta.subarray(0, -5));
  process.stdout.write(delta.subarray(-5));
  notify("item/completed", { threadId, turnId: turn.id, item: assistant });
  notify("item/agentMessage/delta", { threadId, turnId: turn.id, itemId: assistant.id, delta: "Late" });
  turn.items.push(assistant);
  if (drafting) {
    const commentary: Item = {
      id: crypto.randomUUID(), type: "agentMessage", phase: "commentary",
      text: JSON.stringify({ name: "wrong-item", systems: [], layers: ["application"], changes: [] }),
    };
    turn.items.push(commentary);
    notify("item/completed", { threadId, turnId: turn.id, item: commentary });
  }
  turn.status = "completed";
  save();
  notify("turn/completed", { threadId, turn: drafting ? { ...turn, items: [] } : turn });
  reply({ turn: { ...turn, items: [], status: "inProgress" } });
}

function forkThread(params: Methods["thread/fork"][0], reply: (result: object) => void, reject: (message: string) => void) {
  const thread = state.threads[params.threadId];
  const cutoff = thread.turns.findIndex((turn) => turn.id === params.lastTurnId);
  if (params.ephemeral === true && (cutoff === -1 || params.excludeTurns !== true || params.sandbox !== "read-only" ||
      params.approvalPolicy !== "never")) {
    reject("Invalid revision fork settings");
    return;
  }
  const fork: Thread = {
    ...newThread(params.cwd ?? thread.cwd, thread.projectId, params.model ?? thread.model),
    reasoningEffort: thread.reasoningEffort,
    ephemeral: params.ephemeral,
    forkedFromId: thread.id,
    drafting: thread.drafting === true || params.developerInstructions?.includes("Ashtray") === true,
    turns: thread.turns.slice(0, cutoff + 1),
  };
  state.threads[fork.id] = fork;
  reply({ thread: fork, cwd: fork.cwd });
}

const lines = createInterface({ input: process.stdin });
lines.on("close", () => { void browser.stop(true); });
lines.on("line", (line) => {
  const request: unknown = JSON.parse(line);
  if (typeof request !== "object" || request === null) throw new Error("Invalid fixture request.");
  // Only the typed transport under test writes to this fixture.
  const { id, method, params, result, error } = request as Request;
  const reply = (response: object) => write({ id, result: response });
  const reject = (message: string) => write({ id, error: { code: -32_602, message } });
  if (typeof id === "number" && verifyClientResponses.has(id)) {
    if (id === 7 ? result?.decision !== "decline" : error?.code !== -32_601) process.exit(8);
    verifyClientResponses.delete(id);
    return;
  }
  if (typeof id === "number" && finishReviewedTurn && approvalDecisions.has(id)) {
    if (result?.decision !== approvalDecisions.get(id)) process.exit(8);
    approvalDecisions.delete(id);
    if (approvalDecisions.size === 0) {
      finishReviewedTurn();
      finishReviewedTurn = undefined;
    }
    return;
  }
  if (method === "initialize") {
    if (params.capabilities?.experimentalApi !== true || Boolean(process.env.OPENAI_API_KEY) || Boolean(process.env.CODEX_API_KEY)) process.exit(3);
    reply({ codexHome, userAgent: "test", platformFamily: "unix", platformOs: "macos" });
    return;
  }
  if (method === "initialized") {
    initialized = true;
    return;
  }
  if (!initialized) process.exit(2);
  if (method === undefined) {
    write({ id, error: { code: -32_601, message: "Unknown fake server method" } });
    return;
  }

  switch (method) {
    case "account/read": {
      const account = state.account === "chatgpt"
        ? { type: "chatgpt", email: "test@example.com", planType: "plus", workspaceName: null }
        : state.account && { type: state.account };
      reply({ account, userId: null, requiresOpenaiAuth: true });
      break;
    }
    case "account/login/start": {
      if (params.type !== "chatgpt") process.exit(9);
      pendingLogin = crypto.randomUUID();
      const authUrl = new URL("https://auth.openai.com/oauth/authorize");
      authUrl.searchParams.set("redirect_uri", new URL("/auth/callback", browser.url).href);
      authUrl.searchParams.set("state", pendingLogin);
      reply({ type: "chatgpt", loginId: pendingLogin, authUrl: authUrl.href });
      break;
    }
    case "account/login/cancel":
      if (pendingLogin !== null && params.loginId === pendingLogin) {
        reply({ status: "canceled" });
        finishLogin(pendingLogin, "Login process was cancelled.");
      } else {
        reply({ status: "notFound" });
      }
      break;
    case "account/logout":
      state.account = null;
      save();
      reply({});
      notify("account/updated", { authMode: null, planType: null, reason: null });
      break;
    case "model/list": {
      const models = [
        { id: "default-entry", model: "test-default", displayName: "Test Default", isDefault: true, defaultReasoningEffort: "medium",
          supportedReasoningEfforts: ["medium", "high"].map(reasoningEffort => ({ reasoningEffort, description: "" })), hidden: false },
        { id: "other-entry", model: "test-other", displayName: "Test Other", isDefault: false, defaultReasoningEffort: "high",
          supportedReasoningEfforts: ["high", "max", "ultra"].map(reasoningEffort => ({ reasoningEffort, description: "" })), hidden: false },
      ];
      if (params.includeHidden) {
        models.push({ id: "hidden-entry", model: "test-hidden", displayName: "Test Hidden", isDefault: false, defaultReasoningEffort: "low",
          supportedReasoningEfforts: [{ reasoningEffort: "low", description: "" }], hidden: true });
      }
      const index = Number(params.cursor ?? 0);
      reply({ data: models.slice(index, index + 1), nextCursor: index + 1 < models.length ? String(index + 1) : null });
      break;
    }
    case "project/list":
      reply({ data: state.projects, nextCursor: null });
      break;
    case "project/read": {
      const project = state.projects.find(candidate => candidate.id === params.projectId);
      if (project === undefined) reject("Project not found.");
      else reply({ project });
      break;
    }
    case "project/create": {
      const project: Project = {
        id: crypto.randomUUID(),
        name: params.name,
        roots: params.roots,
        idempotencyKey: params.idempotencyKey,
      };
      state.projects.push(project);
      save();
      notify("project/changed", { projectId: project.id });
      reply({ project });
      break;
    }
    case "thread/list": {
      if (params.sourceKinds?.includes("vscode") !== true || params.modelProviders?.length !== 0) process.exit(6);
      const data = Object.values(state.threads).filter(item =>
        item.ephemeral !== true && item.archived === params.archived && item.turns.length > 0);
      reply({ data, nextCursor: null });
      break;
    }
    case "thread/start": {
      if (params.sandbox !== "read-only" || params.approvalPolicy !== "never") process.exit(7);
      const fresh = newThread(params.cwd ?? codexHome, params.projectId ?? null, params.model ?? undefined);
      fresh.drafting = params.developerInstructions?.includes("Ashtray") ?? false;
      state.threads[fresh.id] = fresh;
      notify("thread/started", { thread: fresh });
      reply({ thread: fresh, cwd: fresh.cwd });
      break;
    }
    case "thread/read":
      reply({ thread: state.threads[params.threadId] });
      break;
    case "thread/resume": {
      const thread = state.threads[params.threadId];
      reply({
        thread, cwd: params.cwd ?? codexHome, model: thread.model, reasoningEffort: thread.reasoningEffort ?? null,
      });
      break;
    }
    case "thread/turns/list": {
      const thread = state.threads[params.threadId];
      const cursor = Number(params.cursor ?? 0);
      const sorted = thread.turns.toReversed();
      reply({ data: sorted.slice(cursor, cursor + 2), nextCursor: cursor + 2 < sorted.length ? String(cursor + 2) : null });
      break;
    }
    case "thread/name/set": {
      const thread = state.threads[params.threadId];
      thread.name = params.name;
      notify("thread/name/updated", { threadId: thread.id, threadName: params.name });
      reply({});
      break;
    }
    case "thread/archive":
    case "thread/unarchive": {
      const thread = state.threads[params.threadId];
      thread.archived = method === "thread/archive";
      reply(thread.archived ? {} : { thread });
      break;
    }
    case "thread/fork":
      forkThread(params, reply, reject);
      break;
    case "thread/unsubscribe":
      reply({ status: "unsubscribed" });
      break;
    case "thread/revert": {
      const thread = state.threads[params.threadId];
      thread.turns = thread.turns.slice(0, thread.turns.findIndex((turn) => turn.id === params.beforeTurnId));
      reply({ thread });
      break;
    }
    case "thread/delete":
      // oxlint-disable-next-line typescript/no-dynamic-delete -- Match the stored thread dictionary's on-disk shape.
      delete state.threads[params.threadId];
      reply({});
      break;
    case "turn/start":
      startTurn(params, reply, reject);
      break;
    case "turn/interrupt": {
      const thread = state.threads[params.threadId];
      const turn = thread.turns.find(candidate => candidate.id === params.turnId);
      if (turn === undefined) {
        reject("Turn not found.");
        break;
      }
      turn.status = "interrupted";
      thread.status.type = "idle";
      if (thread.ephemeral === true) save();
      reply({});
      notify("turn/completed", { threadId: thread.id, turn });
      break;
    }
    default:
      write({ id, error: { code: -32_601, message: "Unknown fake server method" } });
  }
});
