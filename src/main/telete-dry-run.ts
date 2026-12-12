import type { TeleteDryRun, TeleteDryRunStage } from "#src/shared/telete-configuration";
import { commandError, readObject, runCommand, teleteEnvironment } from "./telete-runtime";
import { removeTemporaryDirectory, temporaryDirectory } from "#src/filesystem/directories";
import type { DeepReadonly } from "#src/shared/readonly";
import { commitPattern } from "./telete-project";
import { createInterface } from "node:readline";
import { isJsonObject } from "./private-json";
import nodePath from "node:path";
import { spawn } from "node:child_process";
import { writePrivateFile } from "#src/filesystem/write";

const withConfig = async <Result>(
  path: string,
  source: string,
  run: (args: readonly string[], directory: string) => Promise<Result>,
): Promise<Result> => {
  const directory = await temporaryDirectory("principia-telete-");
  const config = nodePath.join(directory, "config.json");
  try {
    await writePrivateFile(config, source);
    return await run(["--config", config, "--config-base", nodePath.dirname(path), "--json"], directory);
  } finally {
    await removeTemporaryDirectory(directory);
  }
};

const validateTeleteConfig = async (binary: string, path: string, source: string): Promise<void> =>
  withConfig(path, source, async (args) => {
    const result = await runCommand(binary, [...args, "validate"], { cwd: nodePath.dirname(path) });
    if (result.error) {
      throw commandError(result, "Telete could not validate the configuration.");
    }
  });

const checkStage = (value: unknown): TeleteDryRunStage["stage"] => {
  if (value === "analyze" || value === "check") {
    return value;
  }
  throw new Error("Telete returned an invalid dry run stage.");
};

const outputText = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }
  return "";
};
const stageResult = (value: unknown): TeleteDryRunStage => {
  if (!isJsonObject(value)) {
    throw new Error("Telete returned an invalid stage result.");
  }
  const stage: TeleteDryRunStage = {
    // oxlint-disable-next-line unicorn/no-null -- A stage with no process exit has a null exit code on the wire.
    exitCode: null,
    stage: checkStage(value.stage),
    stderr: outputText(value.stderr),
    stdout: outputText(value.stdout),
    timedOut: value.timed_out === true,
  };
  if (typeof value.exit_code === "number") {
    stage.exitCode = value.exit_code;
  }

  if (typeof value.failure_reason === "string") {
    stage.error = value.failure_reason;
  }
  return stage;
};

const readUpdate = (id: string, line: string): TeleteDryRun => {
  const value = readObject(line);
  if (typeof value.commit !== "string" || !commitPattern.test(value.commit)) {
    throw new Error("Telete returned an invalid dry run commit.");
  }
  const { commit } = value;
  if (value.event === "stage") {
    return { commit, id, phase: "running", stage: checkStage(value.stage), stages: [] };
  }
  const { phase } = value;
  if (value.event !== "result" || (phase !== "succeeded" && phase !== "failed" && phase !== "cancelled") || !Array.isArray(value.stages)) {
    throw new Error("Telete returned an invalid dry run result.");
  }
  return { commit, id, phase, stages: value.stages.map(stageResult) };
};

type RunSignal = Readonly<Pick<AbortSignal, "throwIfAborted" | "aborted" | "addEventListener" | "removeEventListener">>;
type RunUpdate = (run: DeepReadonly<TeleteDryRun>) => void;
interface DryRunOptions {
  readonly id: string;
  readonly binary: string;
  readonly path: string;
  readonly signal: RunSignal;
  readonly update: RunUpdate;
}

const diagnosticLimit = 8192;
interface Execution {
  readonly cancel: () => void;
  readonly closed: Promise<number | null>;
  readonly lines: ReturnType<typeof createInterface>;
  readonly error: () => Error;
}

const spawnProcess = (
  binary: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env: Readonly<NodeJS.ProcessEnv> },
): Execution => {
  const child = spawn(binary, [...args, "dry-run"], { ...options, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  const launch: { message?: string } = {};
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-diagnosticLimit);
  });
  child.on("error", (error: Readonly<Pick<Error, "message">>) => {
    launch.message = error.message;
  });
  // Wait for close after the child and all its streams exit, even if spawn already emitted error.
  const { promise, resolve } = Promise.withResolvers<number | null>();
  child.once("close", resolve);
  return {
    cancel: (): void => {
      child.kill("SIGTERM");
    },
    closed: promise,
    error: (): Error => commandError({ stderr }, launch.message ?? "Telete did not return a dry run result."),
    lines: createInterface({ crlfDelay: Infinity, input: child.stdout }),
  };
};

const startProcess = (options: DryRunOptions, args: readonly string[], directory: string): ReturnType<typeof spawnProcess> => {
  options.signal.throwIfAborted();
  return spawnProcess(options.binary, args, { cwd: nodePath.dirname(options.path), env: { ...teleteEnvironment(), TMPDIR: directory } });
};

const collect = async (execution: DeepReadonly<Execution>, options: DryRunOptions): Promise<{ result?: TeleteDryRun }> => {
  const output: { result?: TeleteDryRun } = {};
  for await (const line of execution.lines) {
    const current = readUpdate(options.id, line);
    if (current.phase === "running") {
      options.update(current);
    } else {
      output.result = current;
    }
  }
  return output;
};

const readProcess = async (child: DeepReadonly<Execution>, options: DryRunOptions): Promise<{ result?: TeleteDryRun }> => {
  options.signal.addEventListener("abort", child.cancel, { once: true });
  try {
    return await collect(child, options);
  } catch (error) {
    child.cancel();
    throw error;
  } finally {
    child.lines.close();
    await child.closed;
    options.signal.removeEventListener("abort", child.cancel);
  }
};

const runTelete = async (options: DryRunOptions, args: readonly string[], directory: string): Promise<TeleteDryRun> => {
  const child = startProcess(options, args, directory);
  const output = await readProcess(child, options);
  if (output.result) {
    return output.result;
  }
  options.signal.throwIfAborted();
  throw child.error();
};

interface CurrentRun {
  readonly id: string;
  readonly source: string;
  readonly signal: RunSignal;
  readonly resolvePath: () => Promise<string>;
}

const failure = (current: DeepReadonly<TeleteDryRun>, aborted: boolean, error: unknown): DeepReadonly<TeleteDryRun> => {
  if (aborted) {
    return { ...current, phase: "cancelled" };
  } else if (error instanceof Error) {
    return { ...current, error: error.message, phase: "failed" };
  }
  return { ...current, error: "Telete could not run the configuration.", phase: "failed" };
};

class TeleteDryRuns {
  private readonly active = new Map<string, { stop: AbortController; done: Promise<void> }>();
  private closing = false;
  private readonly binary: () => Promise<string>;
  private readonly publish: RunUpdate;
  public constructor(binary: () => Promise<string>, publish: RunUpdate) {
    this.binary = binary;
    this.publish = publish;
  }
  public start(id: string, source: string, resolvePath: () => Promise<string>): void {
    if (this.closing) {
      throw new Error("Principia is closing.");
    }
    if (this.active.has(id)) {
      throw new Error("This dry run is already active.");
    }
    const stop = new AbortController();
    const done = this.track({ id, resolvePath, signal: stop.signal, source });
    this.active.set(id, { done, stop });
  }
  public cancel(id: string): void {
    this.active.get(id)?.stop.abort();
  }
  public async close(): Promise<void> {
    this.closing = true;
    const operations: Promise<void>[] = [];
    for (const { stop, done } of this.active.values()) {
      stop.abort();
      operations.push(done);
    }
    await Promise.allSettled(operations);
  }
  private async track(run: CurrentRun): Promise<void> {
    try {
      await this.run(run);
    } finally {
      this.active.delete(run.id);
    }
  }
  private async run({ id, source, signal, resolvePath }: CurrentRun): Promise<void> {
    let current: DeepReadonly<TeleteDryRun> = { id, phase: "running", stages: [] };
    const update: RunUpdate = (next) => {
      current = next;
      this.publish(next);
    };
    try {
      update(current);
      const path = await resolvePath();
      signal.throwIfAborted();
      const binary = await this.binary();
      const result = await withConfig(path, source, async (args, directory) =>
        runTelete({ binary, id, path, signal, update }, args, directory),
      );
      update(result);
    } catch (error) {
      update(failure(current, signal.aborted, error));
    }
  }
}

export { TeleteDryRuns, validateTeleteConfig };
