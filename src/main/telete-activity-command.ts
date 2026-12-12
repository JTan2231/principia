import { commandError, runCommand, teleteEnvironment } from "./telete-runtime";
import type { ActivityRecord } from "./telete-activity-record";
import type { DeepReadonly } from "#src/shared/readonly";
import { activityRecord } from "./telete-activity-record";
import nodePath from "node:path";
import { privateDirectory } from "#src/filesystem/directories";
import { realpath } from "node:fs/promises";
import { withLock } from "#src/filesystem/lock";
import { writePrivateJson } from "./private-json";

interface ActivityAnchor {
  readonly commonDir: string;
  readonly config: string;
}

const initActivityRepository = async (repo: string): Promise<string> => {
  await privateDirectory(repo);
  const result = await runCommand("/usr/bin/git", ["init", "--quiet", "--template="], { cwd: repo });
  if (result.error) {
    throw commandError(result, "Could not prepare the Telete activity observer.");
  }
  return realpath(nodePath.join(repo, ".git"));
};

const prepareActivityAnchor = async (dataDirectory: string): Promise<ActivityAnchor> => {
  const directory = nodePath.join(dataDirectory, "telete-activity");
  const repo = nodePath.join(directory, "repository");
  const config = nodePath.join(directory, "observer.json");
  return withLock(config, async () => {
    const commonDir = await initActivityRepository(repo);
    await writePrivateJson(config, { repo, state: nodePath.join(directory, "unused-state") });
    return { commonDir, config };
  });
};

interface ReportInput {
  readonly binary: string;
  readonly config: string;
  readonly all?: boolean;
  readonly signal: Pick<AbortSignal, "aborted" | "addEventListener" | "removeEventListener" | "throwIfAborted">;
  readonly onRecord: (record: DeepReadonly<ActivityRecord>) => void;
}

const reportTimeout = 20_000;
const maxLineLength = 33_554_432;
const maxErrorLength = 2048;

type ByteStream = Pick<ReadableStream<Uint8Array<ArrayBuffer>>, "pipeThrough">;
type ReportProcess = Bun.Subprocess<"ignore", "pipe", "pipe">;
type ReportOutput = DeepReadonly<Pick<ReportProcess, "exited" | "stderr" | "stdout">>;
type RunningReport = ReportOutput & Pick<ReportProcess, "exitCode" | "kill" | "signalCode">;

interface ReportContents {
  received: boolean;
  reportedError: boolean;
}

const boundedLine = (text: string): string => {
  if (text.length > maxLineLength) {
    throw new Error("A Telete activity record exceeded the read limit.");
  }
  return text;
};

const readChunk = (pending: string, chunk: string, onRecord: ReportInput["onRecord"]): string => {
  const [first, ...lines] = chunk.split("\n");
  if (lines.length === 0) {
    return boundedLine(pending + first);
  }
  const remainder = lines.pop() ?? "";
  onRecord(activityRecord(boundedLine(pending + first)));
  for (const line of lines) {
    onRecord(activityRecord(boundedLine(line)));
  }
  return boundedLine(remainder);
};

const readRecords = async (
  stream: ByteStream,
  onRecord: ReportInput["onRecord"],
): Promise<ReportContents> => {
  const contents: ReportContents = { received: false, reportedError: false };
  let pending = "";
  const accept: ReportInput["onRecord"] = (record) => {
    contents.received = true;
    contents.reportedError ||= record.type === "discovery" || (record.type === "queue" && Boolean(record.queue.error));
    onRecord(record);
  };
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    pending = readChunk(pending, chunk, accept);
  }
  if (pending.length > 0) {
    throw new Error("Telete activity ended inside a record.");
  }
  return contents;
};

const readError = async (stream: ByteStream): Promise<string> => {
  let error = "";
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    error = (error + chunk).slice(0, maxErrorLength);
  }
  return error;
};

const readReport = async (child: ReportOutput, onRecord: ReportInput["onRecord"]): Promise<void> => {
  const [exitCode, stderr, contents] = await Promise.all([
    child.exited,
    readError(child.stderr),
    readRecords(child.stdout, onRecord),
  ]);
  const partialExit = 1;
  if (exitCode !== 0 && !(exitCode === partialExit && contents.reportedError && !stderr.trim())) {
    throw commandError({ stderr }, "The Telete activity report stopped.");
  }
  if (!contents.received) {
    throw new Error("Telete activity reported no records.");
  }
};

// oxlint-disable-next-line eslint/max-statements -- Keep the deadline, abort listener, and subprocess in the same cleanup scope.
const watchReport = async (
  child: RunningReport,
  { onRecord, signal }: Readonly<Pick<ReportInput, "onRecord" | "signal">>,
): Promise<void> => {
  const activity = { accepting: true };
  const stop = (): void => {
    activity.accepting = false;
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
  };
  const deadline = Promise.withResolvers<never>();
  const timer = setTimeout(() => { deadline.reject(new Error("The Telete activity report timed out.")); }, reportTimeout);
  signal.addEventListener("abort", stop, { once: true });
  try {
    await Promise.race([deadline.promise, readReport(child, (record) => {
      if (activity.accepting) {
        onRecord(record);
      }
    })]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    stop();
    await child.exited.catch(() => {
      // The report reader propagates process errors to the caller.
    });
  }
};

const observeActivity = async (input: ReportInput): Promise<void> => {
  const { all, binary, config, signal } = input;
  signal.throwIfAborted();
  const args = [binary, "--config", config, "activity", "--json"];
  if (all === true) {
    args.push("--all");
  }
  const child = Bun.spawn(args, { env: teleteEnvironment(), stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  try {
    await watchReport(child, input);
  } finally {
    signal.throwIfAborted();
  }
};

export { observeActivity, prepareActivityAnchor };
