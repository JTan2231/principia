import { expect } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chatPermissions } from "../../main/chat-permissions";
import type { AshtrayDraft } from "../../shared/ashtray";
import type { AppEvent, AppState, AshtrayChat, Generation } from "../../shared/rpc";
import { CodexService } from "../service";
import type { Stored } from "./server";

type FinishSignIn = (error?: string) => Promise<number>;

export async function readFixtureState(path: string): Promise<Stored> {
  const saved: unknown = JSON.parse(await readFile(path, "utf8"));
  if (typeof saved !== "object" || saved === null) throw new Error("Invalid fixture state.");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- This file is written by the test fixture in the temporary profile.
  return saved as Stored;
}

export async function withService(
  run: (service: CodexService, events: AppEvent[], finishSignIn: FinishSignIn, home: string) => Promise<void>,
  options?: { initialAccount?: "apiKey" } & Pick<ConstructorParameters<typeof CodexService>[0], "ashtray" | "readAshtrayGuidelines">,
) {
  const home = await mkdtemp(join(tmpdir(), "principia-test-"));
  const binary = join(home, "fake-codex.ts");
  const fixture = await readFile(new URL("server.ts", import.meta.url), "utf8");
  await writeFile(binary, `#!${process.execPath}\n${fixture}`, { mode: 0o700 });
  const events: AppEvent[] = [];
  let authUrl: URL | undefined;
  const service = new CodexService({
    binary, codexHome: home, cwd: home, ashtray: options?.ashtray, chatPermissions: chatPermissions(home),
    readAshtrayGuidelines: options?.readAshtrayGuidelines,
    openSignInUrl: (url) => { authUrl = new URL(url); },
  }, (event) => { events.push(event); });
  try {
    if (options?.initialAccount) {
      await writeFile(join(home, "fake-server.json"), JSON.stringify({ account: options.initialAccount, threads: {} }));
    }
    expect(await service.getState()).toMatchObject({ connection: "ready", account: "signedOut" });
    await run(service, events, async (error) => {
      if (authUrl === undefined) throw new Error("Codex sign-in did not open the browser.");
      expect(authUrl.origin).toBe("https://auth.openai.com");
      const redirect = authUrl.searchParams.get("redirect_uri");
      const state = authUrl.searchParams.get("state");
      if (redirect === null || state === null) throw new Error("Codex sign-in URL was missing callback details.");
      const callback = new URL(redirect);
      callback.searchParams.set("state", state);
      if (error) callback.searchParams.set("error", error);
      const response = await fetch(callback);
      await response.text();
      return response.status;
    }, home);
  } finally {
    await service.close();
    await rm(home, { recursive: true, force: true });
  }
}

export function latestGeneration(state: AppState): Generation | undefined {
  return Object.values(state.generations).at(-1);
}

export async function waitForPhase(service: CodexService, phase: Generation["phase"], clientId?: string) {
  // oxlint-disable eslint/no-await-in-loop -- Poll the live service at a fixed interval.
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const state = await service.getState();
    const generation = clientId ? state.generations[clientId] : latestGeneration(state);
    if (generation?.phase === phase && generation.threadId) return;
    await Bun.sleep(5);
  }
  // oxlint-enable eslint/no-await-in-loop
  throw new Error(`Turn did not reach ${phase}`);
}

export async function waitForAccount(service: CodexService, account: AppState["account"]) {
  // oxlint-disable eslint/no-await-in-loop -- Poll the live service at a fixed interval.
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const state = await service.getState();
    if (state.account === account) return state;
    await Bun.sleep(5);
  }
  // oxlint-enable eslint/no-await-in-loop
  throw new Error(`Account did not reach ${account}`);
}

export async function signIn(service: CodexService, finishSignIn: FinishSignIn) {
  await service.login();
  expect(await finishSignIn()).toBe(200);
  await waitForAccount(service, "signedIn");
}

export function ashtrayStorage(saveDraft: (threadId: string, text: string) => Promise<AshtrayDraft>) {
  const saved = new Map<string, AshtrayChat>();
  return {
    read: (threadId: string) => Promise.resolve(saved.get(threadId) ?? null),
    write: (threadId: string, chat: AshtrayChat) => {
      saved.set(threadId, chat);
      return Promise.resolve();
    },
    saveDraft,
  };
}
