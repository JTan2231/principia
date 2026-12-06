import { resolve } from "node:path";
import { verifyCodexPackage } from "../src/main/pin";
import { isMissingFile } from "../src/main/private-json";

const directory = process.argv.at(2);
try {
  await verifyCodexPackage(directory ?? resolve(import.meta.dir, "../.local/codex"));
} catch (error) {
  const message =
    directory === undefined && isMissingFile(error)
      ? "The pinned Codex package is missing. Run bun run codex:prepare."
      : error instanceof Error ? error.message : "The Codex package could not be verified.";
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
