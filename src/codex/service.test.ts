import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { mkdir, realpath, rename, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chatPermissions } from "../main/chat-permissions";
import type { AshtrayDraft } from "../shared/ashtray";
import { CodexService } from "./service";
import {
  ashtrayStorage, latestGeneration, readFixtureState, signIn, waitForAccount, waitForPhase, withService,
} from "./test-fixtures/client";

function ignoreReopenedCallback() {
  // Reopened service instances do not collect events or perform browser sign-in.
}

test("waits for browser sign-in and allows retry after failure or cancellation", async () => {
  await withService(async (service, events, finishSignIn) => {
    await service.login();
    expect((await service.getState()).account).toBe("signingIn");
    await rejects(service.send({ text: "before sign-in" }), /Sign in/u);
    expect(await finishSignIn("Test sign-in was denied.")).toBe(200);
    expect((await waitForAccount(service, "signedOut")).error).toBeTruthy();

    await service.login();
    expect((await service.getState()).account).toBe("signingIn");
    const beforeCancel = events.length;
    await service.cancelLogin();
    expect((await service.getState()).account).toBe("signedOut");
    expect(await finishSignIn()).toBe(410);
    expect(events.slice(beforeCancel).some(event => event.type === "state" && Boolean(event.state.error))).toBe(false);

    await signIn(service, finishSignIn);
    expect((await service.getState()).error).toBeNull();
  });
});

test("requires ChatGPT sign-in when Codex reports a saved API key", async () => {
  await withService(async (service, _events, finishSignIn) => {
    await rejects(service.send({ text: "with an old credential" }), /Sign in/u);
    await signIn(service, finishSignIn);
  }, { initialAccount: "apiKey" });
});

test("lists reasoning efforts and applies selections to new and existing chats", async () => {
  await withService(async (service, _events, finishSignIn) => {
    await signIn(service, finishSignIn);
    expect(await service.listModels()).toEqual([
      { model: "test-default", displayName: "Test Default", isDefault: true,
        defaultReasoningEffort: "medium", supportedReasoningEfforts: ["medium", "high"] },
      { model: "test-other", displayName: "Test Other", isDefault: false,
        defaultReasoningEffort: "high", supportedReasoningEfforts: ["high", "max", "ultra"] },
    ]);

    const { threadId } = await service.send({ model: "test-other", effort: "ultra", text: "start with selected effort" });
    expect((await service.readChat({ threadId })).chat).toMatchObject({ model: "test-other", reasoningEffort: "ultra" });
    await service.send({ threadId, effort: "max", text: "adjust effort" });
    expect((await service.readChat({ threadId })).chat).toMatchObject({ model: "test-other", reasoningEffort: "max" });
    await service.send({ threadId, model: "test-default", effort: "medium", text: "switch model" });
    expect((await service.readChat({ threadId })).chat).toMatchObject({ model: "test-default", reasoningEffort: "medium" });
  });
});

test("restores selected per-chat permissions and applies explicit access to each turn", async () => {
  await withService(async (service, _events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const { threadId } = await service.send({ permissions: "full-access", text: "use full access" });
    await waitForPhase(service, "completed");
    const other = await service.send({ text: "new chat remains read only" });
    await waitForPhase(service, "completed");
    await service.close();

    const permissions = chatPermissions(home);
    const reopened = new CodexService({
      binary: join(home, "fake-codex.ts"), codexHome: home, cwd: home,
      chatPermissions: permissions, openSignInUrl: ignoreReopenedCallback,
    }, ignoreReopenedCallback);
    try {
      await reopened.getState();
      const { chat } = await reopened.readChat({ threadId });
      expect(chat.permissions).toBe("full-access");
      expect((await reopened.listChats({ archived: false })).data.find(item => item.id === threadId)?.permissions)
        .toBe("full-access");
      expect((await reopened.readChat(other)).chat.permissions).toBeUndefined();

      await reopened.send({ threadId, permissions: chat.permissions, text: "use full access" });
      await waitForPhase(reopened, "completed");
      await reopened.send({ threadId, text: "read only without an explicit selection" });
      await waitForPhase(reopened, "completed");
      expect((await reopened.readChat({ threadId })).chat.permissions).toBe("full-access");

      await reopened.send({ threadId, permissions: "read-only", text: "return to read only" });
      await waitForPhase(reopened, "completed");
      expect((await reopened.readChat({ threadId })).chat.permissions).toBe("read-only");
      await reopened.deleteChat({ threadId });
      expect(await permissions.read(threadId)).toBeUndefined();
    } finally {
      await reopened.close();
    }
  });
});

test("uses the project folder on first sends, follow-ups, and both branch paths", async () => {
  await withService(async (service, events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const directory = join(home, "project");
    await mkdir(directory);
    const project = await service.addProjectFolder(directory);
    expect(project).toMatchObject({ name: "project", path: await realpath(directory) });
    const alias = join(home, "alias");
    await symlink(directory, alias);
    expect(await service.addProjectFolder(alias)).toEqual(project);
    expect(await service.listProjects()).toEqual([project]);
    expect(events).toContainEqual({ type: "projectsChanged" });

    const { threadId } = await service.send({ projectId: project.id, permissions: "ask", text: "work in project" });
    await waitForPhase(service, "completed");
    await service.send({ threadId, text: "follow-up in project" });
    await waitForPhase(service, "completed");

    const { chat, data } = await service.readChat({ threadId });
    expect(chat.projectId).toBe(project.id);
    expect(data).toHaveLength(2);
    // oxlint-disable eslint/no-await-in-loop -- Finish each branch before checking the next.
    for (const turn of data) {
      const branch = await service.branchChat({ threadId, beforeTurnId: turn.id });
      expect((await service.readChat(branch)).chat.projectId).toBe(project.id);
      await service.send({ ...branch, text: "continue in branch" });
      await waitForPhase(service, "completed");
    }
    // oxlint-enable eslint/no-await-in-loop

    const ordinary = await service.send({ text: "unscoped chat" });
    await waitForPhase(service, "completed");
    expect((await service.readChat(ordinary)).chat.projectId).toBeNull();
    await service.archiveChat({ threadId });
    expect((await service.listChats({ archived: true })).data).toMatchObject([{ id: threadId, projectId: project.id }]);
  });
});

test("keeps project history readable when the folder is missing and resumes after restoration", async () => {
  await withService(async (service, _events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const directory = join(home, "project");
    const moved = join(home, "moved");
    await mkdir(directory);
    const project = await service.addProjectFolder(directory);

    await rejects(service.send({ projectId: project.id, text: "disconnect after save" }));
    const recovered = await service.reconnect();
    const threadId = latestGeneration(recovered)?.threadId;
    expect(latestGeneration(recovered)?.phase).toBe("completed");
    if (threadId === undefined || threadId === null) throw new Error("Test chat was not restored.");
    expect(await service.listProjects()).toEqual([project]);

    await rename(directory, moved);
    await rejects(service.send({ threadId, text: "retry when available" }), new RegExp(RegExp.escape(project.path), "u"));
    await rejects(service.send({ projectId: project.id, text: "new chat in missing folder" }), new RegExp(RegExp.escape(project.path), "u"));
    expect(latestGeneration(await service.getState())).toEqual(latestGeneration(recovered));
    expect((await service.readChat({ threadId })).data).toHaveLength(1);

    await rename(moved, directory);
    await service.send({ threadId, text: "retry when available" });
    await waitForPhase(service, "completed");
    expect((await service.readChat({ threadId })).data).toHaveLength(2);
  });
});

test("passes command and file approval decisions back to Codex", async () => {
  await withService(async (service, _events, finishSignIn) => {
    await signIn(service, finishSignIn);
    await service.send({ permissions: "ask", text: "review changes" });
    const generation = latestGeneration(await service.getState());
    expect(generation?.phase).toBe("running");
    expect(generation?.approvals).toMatchObject([
      { kind: "command", detail: "pwd", reason: "Run the command" },
      { kind: "file", detail: "note.txt\nHello", reason: "Write the file", delegated: true },
    ]);
    const command = generation?.approvals?.at(0);
    const file = generation?.approvals?.at(1);
    if (command === undefined || file === undefined) throw new Error("Expected command and file approvals.");
    await service.respondToApproval({ id: command.id, decision: "accept" });
    expect(latestGeneration(await service.getState())?.approvals).toEqual([file]);
    await service.respondToApproval({ id: file.id, decision: "decline" });
    await waitForPhase(service, "completed");
    expect(latestGeneration(await service.getState())?.approvals ?? []).toEqual([]);
  });
});

test("merges streamed items and applies saved chat mutations across pages", async () => {
  await withService(async (service, events, finishSignIn) => {
    await signIn(service, finishSignIn);
    const { threadId } = await service.send({ text: "first" });
    const generation = latestGeneration(await service.getState());
    expect(generation?.phase).toBe("completed");
    expect(generation?.messages.map((message) => message.text)).toEqual(["first", "Final 🟢"]);
    expect(events.some((event) => event.type === "state" && latestGeneration(event.state)?.messages.some(
      (message) => message.text === "Streaming 🟢",
    ) === true)).toBe(true);

    await service.send({ threadId, text: "second" });
    await service.send({ threadId, text: "third" });
    const newest = await service.readChat({ threadId });
    expect(newest.chat.model).toBe("test-default");
    expect(newest.data.map((turn) => turn.messages[0]?.text)).toEqual(["second", "third"]);
    if (newest.nextCursor === null) throw new Error("Expected an older page.");
    const older = await service.readChat({ threadId, cursor: newest.nextCursor });
    expect(older.data[0]?.messages[0]?.text).toBe("first");
    const newestTurn = newest.data.at(0);
    const oldestTurn = older.data.at(0);
    if (newestTurn === undefined || oldestTurn === undefined) throw new Error("Expected both pages to contain turns.");
    const branch = await service.branchChat({ threadId, beforeTurnId: newestTurn.id });
    expect((await service.readChat(branch)).data.map((turn) => turn.messages[0]?.text)).toEqual(["first"]);
    const emptyBranch = await service.branchChat({ threadId, beforeTurnId: oldestTurn.id });
    expect((await service.readChat(emptyBranch)).data).toEqual([]);
    await service.send({ ...emptyBranch, text: "replaced first" });

    await service.revertChat({ threadId, beforeTurnId: newestTurn.id });
    expect((await service.readChat({ threadId })).data.map((turn) => turn.messages[0]?.text)).toEqual(["first"]);
    await service.renameChat({ threadId, name: "Renamed" });
    expect((await service.readChat({ threadId })).chat.name).toBe("Renamed");
    await service.archiveChat({ threadId });
    expect((await service.listChats({ archived: true })).data.map((chat) => chat.id)).toEqual([threadId]);
    await service.restoreChat({ threadId });
    await service.deleteChat(branch);
    expect((await service.listChats({ archived: false })).data.map((chat) => chat.id)).toEqual([threadId, emptyBranch.threadId]);
    expect((await service.logout()).account).toBe("signedOut");
  });
});

test("stops a live turn and reconciles a lost acknowledgement from saved history", async () => {
  await withService(async (service, _events, finishSignIn) => {
    await signIn(service, finishSignIn);
    const running = await service.send({ text: "keep running" });
    expect(latestGeneration(await service.getState())?.phase).toBe("running");
    await service.stop(running);
    await waitForPhase(service, "interrupted");

    await rejects(service.send({ text: "disconnect after save" }));
    const lost = await service.getState();
    expect(lost.connection).toBe("offline");
    expect(latestGeneration(lost)?.phase).toBe("unknown");
    expect(latestGeneration(lost)?.threadId).toBeString();

    const recovered = await service.reconnect();
    expect(recovered.connection).toBe("ready");
    expect(recovered.account).toBe("signedIn");
    expect(latestGeneration(recovered)?.phase).toBe("completed");
    expect(latestGeneration(recovered)?.messages.map((message) => message.text)).toEqual(["disconnect after save", "Final 🟢"]);
    const threadId = latestGeneration(recovered)?.threadId;
    if (threadId === undefined || threadId === null) throw new Error("Test chat was not restored.");
    expect((await service.readChat({ threadId })).data).toHaveLength(1);
  });
});

test("lists a first message before turn admission and stops only the selected concurrent chat", async () => {
  await withService(async (service, events, finishSignIn) => {
    await signIn(service, finishSignIn);
    const clientId = "waiting-chat";
    const text = "wait for another chat";
    const first = service.send({ clientId, text });
    void first.catch(() => {
      // The assertion below awaits the original promise.
    });
    await waitForPhase(service, "sending", clientId);

    const pending = (await service.getState()).generations[clientId];
    const { threadId } = pending;
    if (threadId === null) throw new Error("Expected a chat before turn admission.");
    expect(pending).toMatchObject({ chat: { id: threadId, preview: text }, messages: [{ clientId, text }] });
    expect(events).toContainEqual({ type: "historyChanged", threadId });
    expect((await service.listChats({ archived: false })).data).toMatchObject([{ id: threadId, preview: text }]);
    expect((await service.listChats({ archived: true })).data).toEqual([]);
    expect((await service.readChat({ threadId })).chat.preview).toBe(text);
    await rejects(service.send({ threadId, text: "overlap in the same chat" }), /current operation/u);

    const secondClientId = "running-chat";
    const second = await service.send({ clientId: secondClientId, text: "keep running" });
    expect(await first).toEqual({ threadId });
    expect((await service.getState()).generations).toMatchObject({
      [clientId]: { threadId, phase: "running" },
      [secondClientId]: { threadId: second.threadId, phase: "running" },
    });
    await service.stop({ threadId });
    await waitForPhase(service, "interrupted", clientId);
    expect((await service.getState()).generations[secondClientId].phase).toBe("running");
    await service.renameChat({ threadId, name: "First chat" });
    expect((await service.readChat({ threadId })).chat.name).toBe("First chat");
    await service.stop(second);
    await waitForPhase(service, "interrupted", secondClientId);
  });
});

const draft: AshtrayDraft = { name: "fixture", systems: [], layers: ["application"], changes: [] };

test("saves only the structured final item for a project draft when turn completion omits items", async () => {
  const outputs: string[] = [];
  const ashtray = ashtrayStorage((_threadId, text) => {
    outputs.push(text);
    return Promise.resolve(draft);
  });
  await withService(async (service, events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const directory = join(home, "project");
    await mkdir(directory);
    const project = await service.addProjectFolder(directory);
    const { threadId } = await service.send({ type: "ashtray", projectId: project.id, text: "ashtray fixture" });
    await waitForPhase(service, "completed");
    const { threads } = await readFixtureState(join(home, "fake-server.json"));
    expect(threads[threadId].turns[0].outputSchema).toMatchObject({ type: "object" });
    expect(threads[threadId].turns[0].outputSchema).not.toHaveProperty("description");
    expect(outputs).toEqual([JSON.stringify(draft)]);
    expect(latestGeneration(await service.getState())?.ashtray?.draft).toEqual(draft);
    expect((await service.listChats({ archived: false })).data).toMatchObject([
      { id: threadId, type: "ashtray", projectId: project.id },
    ]);
    const chat = await service.readChat({ threadId });
    expect(chat.chat).toMatchObject({ type: "ashtray", projectId: project.id });
    expect(chat.ashtray?.draft).toEqual(draft);
    expect(chat.data.flatMap((turn) => turn.messages.map((message) => message.text))).toEqual(["ashtray fixture"]);
    expect(events.some((event) => event.type === "state" && latestGeneration(event.state)?.messages.some(
      ({ kind }) => kind === "assistant",
    ) === true)).toBe(false);
    await rejects(service.send({ threadId, text: "another request" }), /already has a saved Ashtray draft/u);
  }, { ashtray });
});

test("passes the latest Ashtray guidelines when retrying a draft in the same chat", async () => {
  const ashtray = ashtrayStorage(() => Promise.resolve(draft));
  const firstGuidelines = "Use only two layers: technical and product";
  const nextGuidelines = "Use technical and product.\nGroup UI copy under product.";
  let guidelines = firstGuidelines;
  let reads = 0;

  await withService(async (service, _events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const { threadId } = await service.send({ type: "ashtray", text: "ashtray interrupted" });
    await waitForPhase(service, "running");
    await service.stop({ threadId });
    await waitForPhase(service, "interrupted");

    guidelines = nextGuidelines;
    await service.send({ threadId, text: "ashtray fixture" });
    await waitForPhase(service, "completed");
    const ordinary = await service.send({ text: "ordinary chat" });
    await waitForPhase(service, "completed");

    const { threads } = await readFixtureState(join(home, "fake-server.json"));
    const [first, next] = threads[threadId].turns;
    const description = "Follow these user guidelines when drafting within the schema requirements.\n\n";
    expect(first.outputSchema).toHaveProperty("description", description + firstGuidelines);
    expect(next.outputSchema).toHaveProperty("description", description + nextGuidelines);
    expect(threads[ordinary.threadId].turns[0].outputSchema).toBeUndefined();
    expect(reads).toBe(2);
  }, { ashtray, readAshtrayGuidelines: () => {
    reads += 1;
    return Promise.resolve(guidelines);
  } });
});

test("retries saving the recovered Ashtray result without another model turn", async () => {
  const outputs: string[] = [];
  const ashtray = ashtrayStorage((_threadId, text) => {
    outputs.push(text);
    if (outputs.length === 1) return Promise.reject(new Error("Ashtray is unavailable."));
    return Promise.resolve(draft);
  });
  await withService(async (service, _events, finishSignIn) => {
    await signIn(service, finishSignIn);
    await rejects(service.send({ type: "ashtray", text: "ashtray disconnect after save" }));
    const recovered = await service.reconnect();
    expect(latestGeneration(recovered)?.ashtray).toMatchObject({ draft: null, error: "Ashtray is unavailable.", canRetrySave: true });
    const threadId = latestGeneration(recovered)?.threadId;
    if (threadId === undefined || threadId === null) throw new Error("Test chat was not restored.");
    await service.retryAshtraySave({ threadId });
    const chat = await service.readChat({ threadId });
    expect(chat.ashtray?.draft).toEqual(draft);
    expect(chat.data).toHaveLength(1);
    expect(outputs).toEqual([JSON.stringify(draft), JSON.stringify(draft)]);
  }, { ashtray });
});

test("implements a recovered Ashtray draft in the original project chat with its saved settings", async () => {
  const original = "ashtray disconnect after save with full access\n\n  Preserve this formatting.\n";
  const plan: AshtrayDraft = {
    name: "fixture",
    systems: ["cli", "store"],
    layers: ["application", "storage"],
    changes: [{ id: 1, pair: ["cli", "store"], kind: "addition", layer: "storage",
      text: "Save the selected mode.", references: "cli.ts\nstore.ts" }],
  };
  const ashtray = ashtrayStorage(() => Promise.resolve(plan));
  await withService(async (service, events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const directory = join(home, "implementation");
    await mkdir(directory);
    const project = await service.addProjectFolder(directory);

    const { threadId } = await service.send({ type: "ashtray", projectId: project.id, text: "ashtray interrupted" });
    await waitForPhase(service, "running");
    await service.stop({ threadId });
    await waitForPhase(service, "interrupted");
    await rejects(service.approveAshtrayDraft({ threadId, draftName: plan.name }), /no saved Ashtray draft/u);
    await rejects(service.send({
      threadId, text: original, model: "test-other", effort: "ultra", permissions: "full-access",
    }));
    expect(latestGeneration(await service.reconnect())?.ashtray?.draft).toEqual(plan);
    const source = await service.readChat({ threadId });
    expect(source.data.flatMap(turn => turn.messages.map(message => message.text)))
      .toEqual(["ashtray interrupted", original]);

    const beforeApproval = events.length;
    expect(await service.approveAshtrayDraft({ threadId, draftName: plan.name })).toEqual({ threadId });
    await waitForPhase(service, "completed");
    const updates = events.slice(beforeApproval).flatMap(event =>
      event.type === "state" ? Object.values(event.state.generations) : []);
    expect(updates.some(update =>
      update.threadId === threadId && update.phase === "running" &&
      update.messages.some(message => message.kind === "assistant" && message.text === "Checking the proposed changes.") &&
      update.messages.some(message => message.kind === "activity" && message.text === "Command (in progress)\n\n~~~\npwd\n~~~")
    )).toBe(true);
    expect(updates.every(update => update.threadId === threadId && (update.approvals?.length ?? 0) === 0)).toBe(true);

    const saved = await readFixtureState(join(home, "fake-server.json"));
    const input = saved.threads[threadId].turns.at(-1)?.items.at(0)?.content?.at(0);
    expect(input?.type === "text" ? input.text : undefined).toBe(
      `Implement the approved Ashtray draft.\n\n## Original request\n\n${original}\n\n## Approved Ashtray draft\n\n${JSON.stringify(plan, null, 2)}`,
    );
    await service.close();
    const reopened = new CodexService({
      binary: join(home, "fake-codex.ts"), codexHome: home, cwd: home, ashtray, openSignInUrl: ignoreReopenedCallback,
    }, ignoreReopenedCallback);
    try {
      expect((await reopened.getState()).generations).toEqual({});
      const chat = await reopened.readChat({ threadId });
      expect(chat.chat).toMatchObject({
        id: threadId, type: "ashtray", projectId: project.id, model: "test-other", reasoningEffort: "ultra",
        permissions: "full-access",
      });
      expect(chat.ashtray?.draft).toEqual(plan);
      const log = chat.data.flatMap(turn => turn.messages);
      expect(log.map(message => message.text)).toEqual([
        original, "Approved Ashtray draft.", "Checking the proposed changes.", "Command (completed)\n\n~~~\npwd\n~~~", "Final 🟢",
      ]);
      expect(log.filter(message => message.kind === "activity")).toHaveLength(1);
      await rejects(reopened.approveAshtrayDraft({ threadId, draftName: plan.name }), /completed implementation run/u);
      expect((await reopened.listChats({ archived: false })).data.map(entry => entry.id)).toEqual([threadId]);
    } finally {
      await reopened.close();
    }
  }, { ashtray });
});

const approvalComments = "  Start with the parser.\n\n\tKeep the command name.\n";

test.each([
  ["multiline comments", approvalComments, `\n\n## Approval comments\n\n${approvalComments}`],
  ["whitespace-only comments", " \n\t  ", ""],
])("builds the Ashtray approval prompt with %s", async (_name, comments, expectedSuffix) => {
  const original = "ashtray disconnect after save with full access";
  const ashtray = ashtrayStorage(() => Promise.resolve(draft));
  await withService(async (service, _events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    await rejects(service.send({
      type: "ashtray", text: original, model: "test-other", effort: "ultra", permissions: "full-access",
    }));
    const threadId = latestGeneration(await service.reconnect())?.threadId;
    if (threadId === undefined || threadId === null) throw new Error("The draft was not recovered.");

    expect(await service.approveAshtrayDraft({ threadId, draftName: draft.name, comments })).toEqual({ threadId });
    await waitForPhase(service, "completed");

    const saved = await readFixtureState(join(home, "fake-server.json"));
    const input = saved.threads[threadId].turns.at(-1)?.items.at(0)?.content?.at(0);
    expect(input?.type === "text" ? input.text : undefined).toBe(
      `Implement the approved Ashtray draft.\n\n## Original request\n\n${original}\n\n## Approved Ashtray draft\n\n${JSON.stringify(draft, null, 2)}${expectedSuffix}`,
    );
  }, { ashtray });
});

test("retries a completed legacy Read-only Ashtray approval with explicitly selected write access", async () => {
  const ashtray = ashtrayStorage(() => Promise.resolve(draft));
  await withService(async (service, _events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const directory = join(home, "project");
    await mkdir(directory);
    const project = await service.addProjectFolder(directory);
    await rejects(service.send({
      type: "ashtray", projectId: project.id, text: "ashtray disconnect after save with full access",
      model: "test-other", effort: "ultra", permissions: "full-access",
    }));
    const recovered = latestGeneration(await service.reconnect());
    const threadId = recovered?.threadId;
    const savedDraft = recovered?.ashtray;
    if (threadId === undefined || threadId === null || savedDraft?.clientId === undefined) {
      throw new Error("The draft was not recovered.");
    }
    expect(savedDraft.draft).toEqual(draft);
    await service.close();

    // Older drafts had no saved permission. The previous approval ran Read-only and returned a normal final response.
    const legacyClientId = crypto.randomUUID();
    const refusal = "I couldn’t implement the approved draft in this read-only session.";
    const path = join(home, "fake-server.json");
    const stored = await readFixtureState(path);
    stored.threads[threadId].turns.push({
      id: crypto.randomUUID(), status: "completed", error: null,
      items: [
        { id: crypto.randomUUID(), type: "userMessage", clientId: legacyClientId, content: [] },
        { id: crypto.randomUUID(), type: "agentMessage", phase: "final_answer", text: refusal },
      ],
    });
    await writeFile(path, JSON.stringify(stored));
    await ashtray.write(threadId, { draft, clientId: savedDraft.clientId, implementationClientIds: [legacyClientId] });

    const reopened = new CodexService({
      binary: join(home, "fake-codex.ts"), codexHome: home, cwd: home, ashtray, openSignInUrl: ignoreReopenedCallback,
    }, ignoreReopenedCallback);
    try {
      await reopened.getState();
      const legacy = await reopened.readChat({ threadId });
      expect(legacy.ashtray?.permissions).toBeUndefined();
      expect(legacy.chat.permissions).toBeUndefined();
      await rejects(reopened.approveAshtrayDraft({ threadId, draftName: draft.name }), /Choose Ask for Approval or Full Access/u);
      await rejects(reopened.approveAshtrayDraft({ threadId, draftName: draft.name, permissions: "read-only" }), /Choose Ask for Approval or Full Access/u);
      expect(await reopened.readChat({ threadId })).toEqual(legacy);

      expect(await reopened.approveAshtrayDraft({ threadId, draftName: draft.name, permissions: "full-access" })).toEqual({ threadId });
      await waitForPhase(reopened, "completed");
      const retried = await reopened.readChat({ threadId });
      expect(retried.ashtray?.permissions).toBe("full-access");
      expect(retried.data.flatMap(turn => turn.messages.map(message => message.text))).toContain(refusal);
      expect(retried.data.at(-1)?.messages.at(-1)?.text).toBe("Final 🟢");
      expect((await reopened.listChats({ archived: false })).data.map(entry => entry.id)).toEqual([threadId]);
      await rejects(reopened.approveAshtrayDraft({ threadId, draftName: draft.name }), /completed implementation run/u);
    } finally {
      await reopened.close();
    }
  }, { ashtray });
});
