import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppEvent, Generation } from "../shared/rpc";
import { CodexService } from "./service";

async function withService(run: (service: CodexService, events: AppEvent[]) => Promise<void>) {
  const home = await mkdtemp(join(tmpdir(), "principia-test-"));
  const binary = join(home, "fake-codex.ts");
  const fixture = await readFile(new URL("./test-fixtures/server.ts", import.meta.url), "utf8");
  await writeFile(binary, `#!${process.execPath}\n${fixture}`, { mode: 0o700 });
  const events: AppEvent[] = [];
  const service = new CodexService({ binary, codexHome: home, cwd: home }, (event) => events.push(event));
  try {
    expect(await service.getState()).toMatchObject({ connection: "ready", account: "signedOut" });
    expect(await service.login({ apiKey: "test-key" })).toMatchObject({ account: "signedIn" });
    await run(service, events);
  } finally {
    await service.close();
    await rm(home, { recursive: true, force: true });
  }
}

async function waitForPhase(service: CodexService, phase: Generation["phase"]) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await service.getState()).generation?.phase === phase) return;
    await Bun.sleep(5);
  }
  throw new Error(`Turn did not reach ${phase}`);
}

test("merges streamed items and applies saved chat mutations across pages", async () => {
  await withService(async (service, events) => {
    const { threadId } = await service.send({ text: "first" });
    const generation = (await service.getState()).generation;
    expect(generation?.phase).toBe("completed");
    expect(generation?.messages.map((message) => message.text)).toEqual(["first", "Final 🟢"]);
    expect(events.some((event) => event.type === "state" && event.state.generation?.messages.some(
      (message) => message.text === "Streaming 🟢",
    ))).toBe(true);

    await service.send({ threadId, text: "second" });
    await service.send({ threadId, text: "third" });
    const newest = await service.readChat({ threadId });
    expect(newest.data.map((turn) => turn.messages[0]?.text)).toEqual(["second", "third"]);
    const older = await service.readChat({ threadId, cursor: newest.nextCursor! });
    expect(older.data[0]?.messages[0]?.text).toBe("first");
    const branch = await service.branchChat({ threadId, beforeTurnId: newest.data[0]!.id });
    expect((await service.readChat(branch)).data.map((turn) => turn.messages[0]?.text)).toEqual(["first"]);
    const emptyBranch = await service.branchChat({ threadId, beforeTurnId: older.data[0]!.id });
    expect((await service.readChat(emptyBranch)).data).toEqual([]);
    await service.send({ ...emptyBranch, text: "replaced first" });

    await service.revertChat({ threadId, beforeTurnId: newest.data[0]!.id });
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
  await withService(async (service) => {
    await service.send({ text: "keep running" });
    expect((await service.getState()).generation?.phase).toBe("running");
    await service.stop();
    await waitForPhase(service, "interrupted");

    await expect(service.send({ text: "disconnect after save" })).rejects.toThrow();
    const lost = await service.getState();
    expect(lost.connection).toBe("offline");
    expect(lost.generation?.phase).toBe("unknown");
    expect(lost.generation?.threadId).toBeString();

    const recovered = await service.reconnect();
    expect(recovered.connection).toBe("ready");
    expect(recovered.generation?.phase).toBe("completed");
    expect(recovered.generation?.messages.map((message) => message.text)).toEqual(["disconnect after save", "Final 🟢"]);
    expect((await service.readChat({ threadId: recovered.generation!.threadId! })).data).toHaveLength(1);
  });
});
