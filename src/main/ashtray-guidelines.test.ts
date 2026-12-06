import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ashtrayGuidelines } from "./ashtray-guidelines";

test("saves multiline Ashtray guidelines and clears them with whitespace", async () => {
  const directory = await mkdtemp(join(tmpdir(), "principia-ashtray-guidelines-"));
  try {
    const settings = ashtrayGuidelines(directory);
    expect(await settings.read()).toBeNull();

    const latest = "Use only two layers: technical and product.\nUse short objectives.";
    await Promise.all([settings.write("Use one layer."), settings.write(latest), settings.flush()]);
    expect(await ashtrayGuidelines(directory).read()).toBe(latest);

    await settings.write(" \n\t");
    expect(await ashtrayGuidelines(directory).read()).toBeNull();
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
