import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { TeleteDryRun, TeleteDryRunStage } from "../shared/telete-configuration";
import { isJsonObject } from "./private-json";
import { commitPattern } from "./telete-project";
import { commandError, readObject, runCommand, teleteEnvironment } from "./telete-runtime";

async function withConfig<Result>(path: string, source: string, run: (args: string[], directory: string) => Promise<Result>): Promise<Result> {
  const directory = await mkdtemp(join(tmpdir(), "principia-telete-"));
  const config = join(directory, "config.json");
  try {
    await writeFile(config, source, { flag: "wx", mode: 0o600 });
    return await run(["--config", config, "--config-base", dirname(path), "--json"], directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function validateTeleteConfig(binary: string, path: string, source: string): Promise<void> {
  return withConfig(path, source, async args => {
    const result = await runCommand(binary, [...args, "validate"], { cwd: dirname(path) });
    if (result.error) throw commandError(result, "Telete could not validate the configuration.");
  });
}

function checkStage(value: unknown) {
  if (value === "analyze" || value === "check") return value;
  throw new Error("Telete returned an invalid dry run stage.");
}

function stageResult(value: unknown): TeleteDryRunStage {
  if (!isJsonObject(value)) throw new Error("Telete returned an invalid stage result.");
  return {
    stage: checkStage(value.stage),
    exitCode: typeof value.exit_code === "number" ? value.exit_code : null,
    stdout: typeof value.stdout === "string" ? value.stdout : "",
    stderr: typeof value.stderr === "string" ? value.stderr : "",
    timedOut: value.timed_out === true,
    error: typeof value.failure_reason === "string" ? value.failure_reason : undefined,
  };
}

function readUpdate(id: string, line: string): TeleteDryRun {
  const value = readObject(line);
  if (typeof value.commit !== "string" || !commitPattern.test(value.commit)) {
    throw new Error("Telete returned an invalid dry run commit.");
  }
  const { commit } = value;
  if (value.event === "stage") {
    return { id, phase: "running", commit, stage: checkStage(value.stage), stages: [] };
  }
  const { phase } = value;
  if (value.event !== "result" || (phase !== "succeeded" && phase !== "failed" && phase !== "cancelled") || !Array.isArray(value.stages)) {
    throw new Error("Telete returned an invalid dry run result.");
  }
  return { id, phase, commit, stages: value.stages.map(stageResult) };
}

type DryRunOptions = {
  id: string;
  path: string;
  signal: AbortSignal;
  update: (run: TeleteDryRun) => void;
};

async function runTelete(binary: string, args: string[], directory: string, { id, path, signal, update }: DryRunOptions) {
  signal.throwIfAborted();
  const child = spawn(binary, [...args, "dry-run"], {
    cwd: dirname(path),
    env: { ...teleteEnvironment(), TMPDIR: directory },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  let launchError: Error | undefined;
  const cancel = () => { child.kill("SIGTERM"); };
  signal.addEventListener("abort", cancel, { once: true });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-8192);
  });
  child.on("error", error => { launchError = error; });
  const closed = new Promise(resolve => { child.once("close", resolve); });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let result: TeleteDryRun | undefined;
  try {
    for await (const line of lines) {
      const current = readUpdate(id, line);
      if (current.phase === "running") update(current);
      else result = current;
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    lines.close();
    await closed;
    signal.removeEventListener("abort", cancel);
  }
  if (result) return result;
  signal.throwIfAborted();
  throw commandError({ stdout: "", stderr, error: launchError }, launchError?.message ?? "Telete did not return a dry run result.");
}

export class TeleteDryRuns {
  private readonly active = new Map<string, { stop: AbortController; done: Promise<void> }>();
  private closing = false;

  constructor(
    private readonly binary: () => Promise<string>,
    private readonly publish: (run: TeleteDryRun) => void,
  ) {}

  start(id: string, source: string, resolvePath: () => Promise<string>) {
    if (this.closing) throw new Error("Principia is closing.");
    if (this.active.has(id)) throw new Error("This dry run is already active.");
    const stop = new AbortController();
    const done = this.run(id, source, stop.signal, resolvePath).finally(() => { this.active.delete(id); });
    this.active.set(id, { stop, done });
  }

  cancel(id: string) {
    this.active.get(id)?.stop.abort();
  }

  async close() {
    this.closing = true;
    const runs = [...this.active.values()];
    for (const { stop } of runs) stop.abort();
    await Promise.allSettled(runs.map(({ done }) => done));
  }

  private async run(id: string, source: string, signal: AbortSignal, resolvePath: () => Promise<string>) {
    let current: TeleteDryRun = { id, phase: "running", stages: [] };
    const update = (next: TeleteDryRun) => {
      current = next;
      this.publish(next);
    };
    try {
      update(current);
      const path = await resolvePath();
      signal.throwIfAborted();
      const binary = await this.binary();
      const result = await withConfig(path, source, (args, directory) => runTelete(binary, args, directory, { id, path, signal, update }));
      update(result);
    } catch (error) {
      update({
        ...current,
        phase: signal.aborted ? "cancelled" : "failed",
        error: signal.aborted ? undefined : error instanceof Error ? error.message : "Telete could not run the configuration.",
      });
    }
  }
}
