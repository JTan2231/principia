import { expect, test } from "bun:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NewChatDefaults } from "../shared/rpc";
import { newChatDefaults } from "./new-chat-defaults";

test("restores the latest new chat settings from private profile storage", async () => {
  const directory = await mkdtemp(join(tmpdir(), "principia-chat-defaults-"));
  try {
    const defaults = newChatDefaults(directory);
    expect(await defaults.read()).toEqual({});

    const first = defaults.write({ type: "chat", permissions: "read-only" });
    const latest: NewChatDefaults = { type: "ashtray", model: "test", effort: "high", permissions: "ask" };
    const second = defaults.write(latest);
    expect(await defaults.read()).toEqual(latest);
    await Promise.all([first, second, defaults.flush()]);

    expect(await newChatDefaults(directory).read()).toEqual(latest);
    // oxlint-disable-next-line eslint/no-bitwise -- Mask off the file type bits before checking permissions.
    expect((await stat(join(directory, "new-chat-defaults.json"))).mode & 0o777).toBe(0o600);
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("uses baseline choices where stored settings are invalid", async () => {
  const directory = await mkdtemp(join(tmpdir(), "principia-chat-defaults-"));
  try {
    const path = join(directory, "new-chat-defaults.json");
    const defaults = newChatDefaults(directory);
    await writeFile(path, "{");
    expect(await defaults.read()).toEqual({});
    await writeFile(path, JSON.stringify({ type: "ashtray", model: 42, effort: "", permissions: "invalid" }));
    expect(await defaults.read()).toEqual({ type: "ashtray" });
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
