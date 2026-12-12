#!/usr/bin/env bun
import { UsageError, color } from "./help";
import { decodeText, message } from "../io/store";
import type { Input } from "../core/commands";
import { diagnostic } from "../display/text";
import { execute } from "../core/execute";
import { hasCode } from "../io/lock";
import { parse } from "./parse";
import { render } from "../display/view";

const failed = 1;
const syntax = 2;
const write = async (text: string, stderr = false): Promise<void> => {
  if (!text) { return; }
  if (stderr) { await Bun.write(Bun.stderr, `${text}\n`); return; }
  await Bun.write(Bun.stdout, `${text}\n`);
};
const argumentOffset = 2;
const readInput = async (args: Input): Promise<Input> => {
  if (args.json !== "-") { return args; }
  try {
    return { ...args, json: decodeText(await Bun.stdin.bytes()) };
  } catch (error) {
    throw new Error(`read JSON from stdin: ${message(error)}`, { cause: error });
  }
};
const main = async (): Promise<void> => {
  const request = parse(Bun.argv.slice(argumentOffset));
  if (typeof request === "string") { await write(color(request, false)); return; }
  const args = await readInput(request.args);
  const result = await execute({ ...request, args }, "standalone");
  await write(render(result));
  if ("failures" in result && result.failures.length > 0) {
    throw new Error(`search results are incomplete:\n${result.failures.join("\n")}`);
  }
};
try {
  await main();
} catch (error) {
  if (error instanceof UsageError) {
    process.exitCode = syntax;
    await write(color(error.message, true), true);
  } else if (!hasCode(error, "EPIPE")) {
    process.exitCode = failed;
    await write(diagnostic(`ashtray: ${message(error)}`), true);
  }
}
