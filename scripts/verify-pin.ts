import { resolve } from "node:path";
import { verifyCodexPackage } from "../src/main/pin";

const directory = process.argv[2];
try {
  await verifyCodexPackage(directory ?? resolve(import.meta.dir, "../.local/codex"));
} catch (error) {
  const message =
    directory === undefined && error instanceof Error && "code" in error && error.code === "ENOENT"
      ? "The pinned Codex package is missing. Run bun run codex:prepare."
      : error instanceof Error ? error.message : "The Codex package could not be verified.";
  console.error(message);
  process.exitCode = 1;
}
