import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

type Item = { id: string; type: string; content?: object[]; text?: string; clientId?: string; phase?: string };
type Turn = { id: string; items: Item[]; status: string; error: null };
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
};
type Project = { id: string; name: string; roots: { path: string }[]; idempotencyKey: string };
type Stored = { account: "chatgpt" | "apiKey" | null; threads: Record<string, Thread>; projects: Project[] };

const codexHome = process.env.CODEX_HOME!;
const path = join(codexHome, "fake-server.json");
let state: Stored = { account: null, threads: {}, projects: [] };
try {
  Object.assign(state, JSON.parse(readFileSync(path, "utf8")));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
const save = () => writeFileSync(path, JSON.stringify(state));
const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
const notify = (method: string, params: object) => write({ method, params });
const newThread = (cwd: string, projectId: string | null, model = "test-default"): Thread => ({
  id: crypto.randomUUID(), name: null, preview: "", updatedAt: Date.now() / 1_000,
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

const lines = createInterface({ input: process.stdin });
lines.on("close", () => { void browser.stop(true); });
lines.on("line", (line) => {
  const { id, method, params, result, error } = JSON.parse(line);
  const reply = (result: object) => write({ id, result });
  const reject = (message: string) => write({ id, error: { code: -32602, message } });
  const thread = state.threads[params?.threadId];
  if (typeof id === "number" && verifyClientResponses.has(id)) {
    if (id === 7 ? result?.decision !== "decline" : error?.code !== -32601) process.exit(8);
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
    if (!params.capabilities.experimentalApi || process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY) process.exit(3);
    reply({ codexHome, userAgent: "test", platformFamily: "unix", platformOs: "macos" });
    return;
  }
  if (method === "initialized") {
    initialized = true;
    return;
  }
  if (!initialized) process.exit(2);

  switch (method) {
    case "account/read": {
      const account = state.account === "chatgpt"
        ? { type: "chatgpt", email: "test@example.com", planType: "plus", workspaceName: null }
        : state.account && { type: state.account };
      reply({ account, userId: null, requiresOpenaiAuth: true });
      break;
    }
    case "account/login/start": {
      if (params?.type !== "chatgpt") process.exit(9);
      pendingLogin = crypto.randomUUID();
      const authUrl = new URL("https://auth.openai.com/oauth/authorize");
      authUrl.searchParams.set("redirect_uri", new URL("/auth/callback", browser.url).href);
      authUrl.searchParams.set("state", pendingLogin);
      reply({ type: "chatgpt", loginId: pendingLogin, authUrl: authUrl.href });
      break;
    }
    case "account/login/cancel":
      if (pendingLogin && params?.loginId === pendingLogin) {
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
      const project = state.projects.find(project => project.id === params.projectId);
      if (project) reply({ project });
      else reject("Project not found.");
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
    case "thread/list":
      if (!params.sourceKinds.includes("vscode") || params.modelProviders.length !== 0) process.exit(6);
      reply({ data: Object.values(state.threads).filter((item) => item.archived === params.archived && item.turns.length), nextCursor: null });
      break;
    case "thread/start": {
      if (params.sandbox !== "read-only" || params.approvalPolicy !== "never") process.exit(7);
      const fresh = newThread(params.cwd ?? codexHome, params.projectId ?? null, params.model);
      fresh.drafting = params.developerInstructions?.includes("Ashtray") ?? false;
      state.threads[fresh.id] = fresh;
      notify("thread/started", { thread: fresh });
      reply({ thread: fresh, cwd: fresh.cwd });
      break;
    }
    case "thread/read":
      reply({ thread });
      break;
    case "thread/resume":
      reply({
        thread, cwd: params.cwd ?? codexHome, model: thread.model, reasoningEffort: thread.reasoningEffort ?? null,
      });
      break;
    case "thread/turns/list": {
      const cursor = Number(params.cursor ?? 0);
      const sorted = [...thread.turns].reverse();
      reply({ data: sorted.slice(cursor, cursor + 2), nextCursor: cursor + 2 < sorted.length ? String(cursor + 2) : null });
      break;
    }
    case "thread/name/set":
      thread.name = params.name;
      notify("thread/name/updated", { threadId: thread.id, threadName: params.name });
      reply({});
      break;
    case "thread/archive":
    case "thread/unarchive":
      thread.archived = method === "thread/archive";
      reply(thread.archived ? {} : { thread });
      break;
    case "thread/fork": {
      const cutoff = thread.turns.findIndex((turn) => turn.id === params.lastTurnId);
      const fork = {
        ...newThread(params.cwd ?? codexHome, thread.projectId, thread.model),
        turns: thread.turns.slice(0, cutoff + 1),
      };
      state.threads[fork.id] = fork;
      reply({ thread: fork, cwd: fork.cwd });
      break;
    }
    case "thread/revert":
      thread.turns = thread.turns.slice(0, thread.turns.findIndex((turn) => turn.id === params.beforeTurnId));
      reply({ thread });
      break;
    case "thread/delete":
      delete state.threads[thread.id];
      reply({});
      break;
    case "turn/start": {
      const text: string = params.input[0].text;
      const disconnectDraft = text.startsWith("ashtray disconnect after save");
      const fullAccessDraft = text.startsWith("ashtray disconnect after save with full access");
      const implementation = text.startsWith("Implement the approved Ashtray draft.");
      const project = state.projects.find(candidate => candidate.id === thread.projectId);
      const expectedCwd = project?.roots[0]?.path ?? codexHome;
      if (thread.cwd !== expectedCwd || params.cwd !== undefined) {
        reject("Unexpected working directory in turn/start");
        break;
      }
      const expectedEffort = fullAccessDraft ? "ultra" : expectedEfforts.get(text);
      const settings = params.collaborationMode?.settings;
      if (implementation
        ? params.collaborationMode?.mode !== "default" || settings?.reasoning_effort !== "ultra" ||
          settings.model !== "test-other" || !settings.developer_instructions?.includes("Implement the approved Ashtray draft")
        : params.effort !== expectedEffort) {
        write({ id, error: { code: -32602, message: "Unexpected reasoning effort in turn/start" } });
        break;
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
        write({ id, error: { code: -32602, message: "Unexpected permissions in turn/start" } });
        break;
      }
      const drafting = text === "ashtray fixture" || text === "ashtray interrupted" || disconnectDraft;
      const schema = params.outputSchema;
      if ((drafting || implementation) !== Boolean(thread.drafting) || (drafting
        ? schema?.type !== "object" || schema?.additionalProperties !== false
        : schema !== undefined)) {
        write({ id, error: { code: -32602, message: "Unexpected Ashtray output schema" } });
        break;
      }
      thread.model = settings?.model ?? params.model ?? thread.model;
      thread.reasoningEffort = settings?.reasoning_effort ?? params.effort ?? thread.reasoningEffort;
      const user: Item = { id: crypto.randomUUID(), type: "userMessage", clientId: params.clientUserMessageId, content: params.input };
      const assistant: Item = drafting ? {
        id: crypto.randomUUID(), type: "agentMessage", phase: "final_answer",
        text: JSON.stringify({ name: "fixture", systems: [], layers: ["application"], changes: [] }),
      } : { id: crypto.randomUUID(), type: "agentMessage", text: "Final 🟢" };
      const turn: Turn = { id: crypto.randomUUID(), items: [user], status: "inProgress", error: null };
      const { id: threadId } = thread;
      const addTurn = () => {
        thread.turns.push(turn);
        if (!thread.preview) thread.preview = text;
      };
      const startTurn = () => {
        notify("turn/started", { threadId, turn: { ...turn, items: [] } });
        notify("item/completed", { threadId, turnId: turn.id, item: user });
      };
      if (text === "wait for another chat") {
        startWaitingTurn = () => {
          addTurn();
          startTurn();
          thread.status.type = "active";
          reply({ turn });
        };
        break;
      }
      addTurn();
      if (text === "disconnect after save" || disconnectDraft) {
        turn.items.push(assistant);
        turn.status = "completed";
        save();
        process.exit(4);
      }
      startTurn();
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
      if (text === "keep running" || text === "ashtray interrupted") {
        thread.status.type = "active";
        reply({ turn });
        startWaitingTurn?.();
        startWaitingTurn = undefined;
        break;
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
        break;
      }
      verifyClientResponses = new Set([7, 8]);
      write({ id: 7, method: "item/commandExecution/requestApproval", params: {} });
      write({ id: 8, method: "unknown/request", params: {} });
      const delta = Buffer.from(`${JSON.stringify({ method: "item/agentMessage/delta", params: {
        threadId, turnId: turn.id, itemId: assistant.id, delta: "Streaming 🟢",
      } })}\n`);
      process.stdout.write(delta.subarray(0, delta.length - 5));
      process.stdout.write(delta.subarray(delta.length - 5));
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
      break;
    }
    case "turn/interrupt": {
      const turn = thread.turns.find((turn) => turn.id === params.turnId)!;
      turn.status = "interrupted";
      thread.status.type = "idle";
      reply({});
      notify("turn/completed", { threadId: thread.id, turn });
      break;
    }
    default:
      write({ id, error: { code: -32601, message: "Unknown fake server method" } });
  }
});
