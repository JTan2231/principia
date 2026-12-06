import { isMissingFile } from "#src/main/private-json";
import path from "node:path";
import { verifyCodexPackage } from "#src/main/pin";

const argumentIndex = 2;
const directory = process.argv.at(argumentIndex);
const reportFailure = (error: unknown): void => {
    if (process.argv.length <= argumentIndex && isMissingFile(error)) {
      process.stderr.write("The pinned Codex package is missing. Run bun run codex:prepare.\n");
    } else if (error instanceof Error) {
      process.stderr.write(`${error.message}\n`);
    } else {
      process.stderr.write("The Codex package could not be verified.\n");
    }
    process.exitCode = 1;
  };

try {
  await verifyCodexPackage(directory ?? path.resolve(import.meta.dir, "../.local/codex"));
} catch (error) {
  reportFailure(error);
}
