import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";
import { runCommand } from "./telete-runtime";

interface ProcessSample {
  readonly id: string;
  readonly pid: number;
  readonly ppid: number;
  readonly started: string;
  readonly executable: string;
  readonly name: string;
}

const timeout = 3000;
const nextWord = 1;
const noMatchingProcess = 1;
const ps = async (args: readonly string[]): Promise<{ stdout: string; error?: Error }> =>
  runCommand("/bin/ps", args, { env: { LC_ALL: "C", TZ: "UTC" }, timeout });

const sampleLine = (line: string): ProcessSample[] => {
  const fields = /^\s*(?<pid>\d+)\s+(?<ppid>\d+)\s+(?<date>\w{3}\s+\w{3}\s+\d+\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(?<state>\S+)\s+(?<executable>.+)$/u.exec(line)?.groups;
  if (!fields || fields.state.startsWith("Z")) {
    return [];
  }
  const started = fields.date.replaceAll(/\s+/gu, " ");
  return [{
    executable: fields.executable,
    id: `${fields.pid}@${started}`,
    name: nodePath.basename(fields.executable),
    pid: Number(fields.pid),
    ppid: Number(fields.ppid),
    started,
  }];
};

const sampleProcesses = async (): Promise<ProcessSample[]> => {
  const result = await ps(["-xww", "-o", "pid=,ppid=,lstart=,state=,comm="]);
  if (result.error) {
    throw new Error("Could not read the macOS process list.");
  }
  const samples = result.stdout.split("\n").flatMap((line) => sampleLine(line));
  if (!samples.some(({ pid }) => pid === process.pid)) {
    throw new Error("The macOS process list is incomplete.");
  }
  return samples;
};

const codexNames = new Set(["codex", "codex-aarch64-apple-darwin"]);
const modes = new Map([["e", "Codex exec"], ["exec", "Codex exec"], ["review", "Codex review"], ["resume", "Codex resume"], ["fork", "Codex fork"]]);
const optionValues = new Set(["-c", "--config", "-m", "--model", "-s", "--sandbox", "-a", "--ask-for-approval",
  "-C", "--cd", "-p", "--profile", "--add-dir", "--enable", "--disable", "-i", "--image", "--remote", "--remote-auth-token-env", "--env", "--local-provider"]);
const infoFlags = new Set(["-h", "--help", "-V", "--version"]);
const commands = new Set(["agents", "tcp-tunnel", "login", "git-credential", "logout", "mcp", "plugin", "app",
  "remote-control", "completion", "apply", "a", "cloud", "update", "doctor", "sandbox", "debug", "execpolicy", "queue", "archive", "delete",
  "migrate-rollouts", "migrate-nfs-db", "unarchive", "responses-api-proxy", "exec-server", "features", "help"]);

const commandLabel = (word: string, next?: string): string => {
  if (commands.has(word) || infoFlags.has(next ?? "")) {
    return "";
  }
  if (word === "app-server") {
    if (!isDefined(next) || next.startsWith("--listen") || next.startsWith("--analytics")) {
      return "Codex App Server";
    }
    return "";
  }
  return modes.get(word) ?? "Codex";
};

const firstCommand = (words: readonly string[]): string => {
  let skip = false;
  for (const [index, word] of words.entries()) {
    if (skip) {
      skip = false;
    } else if (infoFlags.has(word)) {
      return "";
    } else if (word.startsWith("-")) {
      skip = optionValues.has(word);
    } else {
      return commandLabel(word, words[index + nextWord]);
    }
  }
  return "Codex";
};

type Candidates = Readonly<Pick<ReadonlyMap<string, ProcessSample>, "get">>;

const modeLabel = (args: string, sample?: ProcessSample): string => {
  // Match the whole executable, including spaces in its path, before reading the mode.
  const invocation = sample && [sample.executable, sample.name].find((name) => args === name || args.startsWith(`${name} `));
  if (!isDefined(invocation)) {
    return "";
  }
  return firstCommand(args.slice(invocation.length).trim().split(/\s+/u));
};

const modeLine = (line: string, candidates: Candidates): (readonly [string, string])[] => {
  const fields = /^\s*(?<pid>\d+)\s+(?<date>\w{3}\s+\w{3}\s+\d+\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(?<args>.+)$/u.exec(line)?.groups;
  if (!fields) {
    return [];
  }
  const id = `${fields.pid}@${fields.date.replaceAll(/\s+/gu, " ")}`;
  const label = modeLabel(fields.args, candidates.get(id));
  if (label.length > 0) {
    return [[id, label]];
  }
  return [];
};

const agentLabels = async (samples: readonly ProcessSample[]): Promise<Map<string, string>> => {
  const candidates = samples.filter(({ name }) => codexNames.has(name));
  if (candidates.length === 0) {
    return new Map();
  }
  const result = await ps(["-ww", "-p", candidates.map(({ pid }) => pid).join(","), "-o", "pid=,lstart=,args="]);
  // The selector returns exit code 1 when every selected process has just exited.
  if (result.error && !("code" in result.error && result.error.code === noMatchingProcess && result.stdout.trim() === "")) {
    throw new Error("Could not read the Codex process modes.");
  }
  const byId = new Map(candidates.map((sample) => [sample.id, sample]));
  return new Map(result.stdout.split("\n").flatMap((line) => modeLine(line, byId)));
};

export { agentLabels, codexNames, sampleProcesses, type ProcessSample };
