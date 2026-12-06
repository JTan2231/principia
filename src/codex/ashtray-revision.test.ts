import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { AshtrayCellComment, AshtrayDraft } from "../shared/ashtray";
import type { AshtrayRevision } from "../shared/rpc";
import type { CodexService } from "./service";
import { ashtrayStorage, readFixtureState, signIn, waitForPhase, withService } from "./test-fixtures/client";
import type { Stored } from "./test-fixtures/server";

const reviewRequest = "ashtray review fixture";
const reviewDraft: AshtrayDraft = {
  name: "fixture",
  systems: ["cli", "store"],
  layers: ["application", "storage"],
  changes: [{
    id: 1, pair: ["cli", "store"], kind: "addition", layer: "storage", text: "Save preferences.", references: "",
  }],
};

async function waitForRevision(service: CodexService, threadId: string, phase: AshtrayRevision["phase"]) {
  // oxlint-disable eslint/no-await-in-loop -- Poll the live service at a fixed interval.
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const revision = (await service.getState()).ashtrayRevisions?.[threadId];
    if (revision?.phase === phase) return revision;
    await Bun.sleep(5);
  }
  // oxlint-enable eslint/no-await-in-loop
  const revision = (await service.getState()).ashtrayRevisions?.[threadId];
  throw new Error(`Revision did not reach ${phase}. Last revision state: ${JSON.stringify(revision)}`);
}

function assertReviewPrompt(prompt: string | undefined, current: AshtrayDraft, comments: AshtrayCellComment[]) {
  expect(prompt).toBe(
    "Revise the Ashtray draft using the cell comments below.\n\n" +
    "Use the current draft as the baseline. Return the complete revised draft.\n\n" +
    `## Current Ashtray draft\n\n${JSON.stringify(current, null, 2)}\n\n` +
    `## Cell comments\n\n${JSON.stringify(comments, null, 2)}`,
  );
}

function expectSourceTurns(turns: Stored["threads"][string]["turns"], approved: AshtrayDraft, notes: string) {
  expect(turns).toHaveLength(2);
  const originalInput = turns[0].items[0].content?.[0];
  expect(originalInput?.type === "text" ? originalInput.text : undefined).toBe(reviewRequest);
  const implementationInput = turns[1].items[0].content?.[0];
  expect(implementationInput?.type === "text" ? implementationInput.text : undefined).toBe(
    `Implement the approved Ashtray draft.\n\n## Original request\n\n${reviewRequest}\n\n` +
    `## Approved Ashtray draft\n\n${JSON.stringify(approved, null, 2)}\n\n## Approval comments\n\n${notes}`,
  );
  expect(JSON.stringify(turns)).not.toContain("revision marker");
}

test("revises twice on separate Codex forks and approves only the current draft in the source chat", async () => {
  const first: AshtrayDraft = {
    ...reviewDraft, name: "fixture-first",
    changes: [{ ...reviewDraft.changes[0], text: "Save preferences (fixture-first)." }],
  };
  const second: AshtrayDraft = {
    ...reviewDraft, name: "fixture-second",
    changes: [{ ...reviewDraft.changes[0], text: "Save preferences (fixture-second)." }],
  };
  const firstComments: AshtrayCellComment[] = [
    { layer: "storage", kind: "addition", pair: ["cli", "store"], text: "First revision marker.\nCheck recovery." },
    { layer: "application", kind: "modification", pair: ["cli", "cli"], text: "Add the missing command." },
  ];
  const secondComments: AshtrayCellComment[] = [
    { layer: "storage", kind: "addition", pair: ["cli", "store"], text: "Second revision marker." },
  ];
  const saves: { key: string; text: string }[] = [];
  const ashtray = ashtrayStorage((key, text) => {
    saves.push({ key, text });
    if (saves.length === 2) return Promise.reject(new Error("Ashtray is unavailable."));
    return Promise.resolve(text.includes(first.name) ? first : text.includes(second.name) ? second : reviewDraft);
  });

  await withService(async (service, _events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const directory = join(home, "revision");
    await mkdir(directory);
    const project = await service.addProjectFolder(directory);
    const { threadId } = await service.send({
      type: "ashtray", projectId: project.id, text: reviewRequest, model: "test-other", effort: "ultra",
    });
    await waitForPhase(service, "completed");
    const source = await service.readChat({ threadId });
    expect(source.ashtray?.draft).toEqual(reviewDraft);

    await service.reviseAshtrayDraft({ threadId, draftName: reviewDraft.name, comments: firstComments });
    const failure = await waitForRevision(service, threadId, "failed");
    expect(failure).toMatchObject({ draftName: reviewDraft.name, canRetrySave: true });
    expect(failure.error).toContain("Ashtray is unavailable.");
    expect((await service.readChat({ threadId })).ashtray?.draft).toEqual(reviewDraft);

    await service.retryAshtrayRevisionSave({ threadId });
    await waitForRevision(service, threadId, "completed");
    expect((await service.readChat({ threadId })).ashtray?.draft).toEqual(first);
    expect(saves).toHaveLength(3);
    expect(saves[1]).toEqual(saves[2]);

    await service.reviseAshtrayDraft({ threadId, draftName: first.name, comments: secondComments });
    await waitForRevision(service, threadId, "completed");
    expect(saves).toHaveLength(4);
    expect(new Set([saves[0].key, saves[1].key, saves[3].key]).size).toBe(3);
    const revised = await service.readChat({ threadId });
    expect(revised.data).toEqual(source.data);
    expect(revised.ashtray).toMatchObject({ clientId: source.ashtray?.clientId, draft: second });
    expect((await service.listChats({ archived: false })).data.map(chat => chat.id)).toEqual([threadId]);
    expect((await service.listChats({ archived: true })).data).toEqual([]);

    await rejects(service.approveAshtrayDraft({ threadId, draftName: first.name, permissions: "full-access" }),
      /changed|current/u);
    const notes = "Implement the storage change first.";
    expect(await service.approveAshtrayDraft({ threadId, draftName: second.name, permissions: "full-access", comments: notes }))
      .toEqual({ threadId });
    await waitForPhase(service, "completed");

    const { threads } = await readFixtureState(join(home, "fake-server.json"));
    const sourceTurns = threads[threadId].turns;
    expectSourceTurns(sourceTurns, second, notes);

    const forks = Object.values(threads).filter(thread => thread.forkedFromId === threadId);
    expect(forks).toHaveLength(2);
    const prompts = forks.map(fork => {
      expect(fork).toMatchObject({ ephemeral: true, projectId: project.id, cwd: project.path,
        model: "test-other", reasoningEffort: "ultra" });
      expect(fork.turns).toHaveLength(2);
      expect(fork.turns[0]).toEqual(sourceTurns[0]);
      const input = fork.turns[1].items[0].content?.[0];
      return input?.type === "text" ? input.text : undefined;
    });
    assertReviewPrompt(prompts[0], reviewDraft, firstComments);
    assertReviewPrompt(prompts[1], first, secondComments);
  }, { ashtray });
});

test("uses current Ashtray guidelines on revisions and omits them during implementation", async () => {
  const firstGuidelines = "Use the technical and product layers.";
  const revisionGuidelines = "Use the application and storage layers.\nUse storage for persistence.";
  const firstName = "fixture-first";
  const secondName = "fixture-second";
  const firstComment: AshtrayCellComment = {
    layer: "storage", kind: "addition", pair: ["cli", "store"], text: "First revision marker.",
  };
  const ashtray = ashtrayStorage((_key, output) => {
    const name = output.includes(secondName) ? secondName : output.includes(firstName) ? firstName : reviewDraft.name;
    return Promise.resolve({ ...reviewDraft, name });
  });
  let guidelines = firstGuidelines;
  let reads = 0;

  await withService(async (service, _events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const { threadId } = await service.send({ type: "ashtray", text: reviewRequest, model: "test-other", effort: "ultra" });
    await waitForPhase(service, "completed");

    guidelines = revisionGuidelines;
    await service.reviseAshtrayDraft({ threadId, draftName: reviewDraft.name, comments: [firstComment] });
    await waitForRevision(service, threadId, "completed");

    guidelines = " \n\t";
    await service.reviseAshtrayDraft({
      threadId, draftName: firstName, comments: [{ ...firstComment, text: "Second revision marker." }],
    });
    await waitForRevision(service, threadId, "completed");

    guidelines = revisionGuidelines;
    await service.approveAshtrayDraft({ threadId, draftName: secondName, permissions: "full-access" });
    await waitForPhase(service, "completed");

    const { threads } = await readFixtureState(join(home, "fake-server.json"));
    const [source, implementation] = threads[threadId].turns;
    const forks = Object.values(threads).filter(thread => thread.forkedFromId === threadId);
    const description = "Follow these user guidelines when drafting within the schema requirements.\n\n";
    expect(source.outputSchema).toHaveProperty("description", description + firstGuidelines);
    expect(forks[0].turns[1].outputSchema).toHaveProperty("description", description + revisionGuidelines);
    expect(forks[1].turns[1].outputSchema).toMatchObject({ type: "object" });
    expect(forks[1].turns[1].outputSchema).not.toHaveProperty("description");
    expect(implementation.outputSchema).toBeUndefined();
    expect(reads).toBe(3);
  }, { ashtray, readAshtrayGuidelines: () => {
    reads += 1;
    return Promise.resolve(guidelines);
  } });
});

test("cancels a running Ashtray revision without changing the source draft", async () => {
  const ashtray = ashtrayStorage(() => Promise.resolve(reviewDraft));
  await withService(async (service, _events, finishSignIn, home) => {
    await signIn(service, finishSignIn);
    const { threadId } = await service.send({
      type: "ashtray", text: reviewRequest, model: "test-other", effort: "ultra",
    });
    await waitForPhase(service, "completed");
    await service.reviseAshtrayDraft({ threadId, draftName: reviewDraft.name, comments: [{
      layer: "storage", kind: "addition", pair: ["cli", "store"], text: "Hold revision marker.",
    }] });
    await waitForRevision(service, threadId, "running");
    expect((await service.listChats({ archived: false })).data.map(chat => chat.id)).toEqual([threadId]);
    await rejects(service.approveAshtrayDraft({ threadId, draftName: reviewDraft.name, permissions: "full-access" }),
      /operation|revision/u);
    await service.stopAshtrayRevision({ threadId });
    await waitForRevision(service, threadId, "interrupted");
    expect((await service.readChat({ threadId })).ashtray?.draft).toEqual(reviewDraft);
    const { threads } = await readFixtureState(join(home, "fake-server.json"));
    expect(threads[threadId].turns).toHaveLength(1);
    const fork = Object.values(threads).find(thread => thread.forkedFromId === threadId);
    expect(fork?.turns.at(-1)?.status).toBe("interrupted");
  }, { ashtray });
});
