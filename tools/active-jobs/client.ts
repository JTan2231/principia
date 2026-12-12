import { activeJobsDirectory, endpointName, socketPath } from "../../src/profile/locations";
import { withRegularFile } from "../../src/filesystem/read";
import { lstat, readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { ActiveJobsSnapshot, TeleteJob } from "../../src/shared/telete-dashboard";
import { chatTitles } from "../search/codex";
import { object } from "../search/codex-items";

const timeoutMs = 3000;
const unavailable = () => new Error("Open Principia with the selected profile and try again. No active desktop is available.");

const endpoints = async (directory: string): Promise<string[]> => {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries.filter(entry => entry.isFile() && endpointName.test(entry.name)).map(entry => entry.name);
  } catch (error) {
    if (object(error).code === "ENOENT") { throw unavailable(); }
    throw error;
  }
};

const readInstance = async (directory: string, name: string, signal: AbortSignal): Promise<ActiveJobsSnapshot | undefined> => {
  try {
    const address = await withRegularFile(join(directory, name), async file => file.readFile({ encoding: "utf8", signal }));
    const { unix } = object(JSON.parse(address));
    if (typeof unix !== "string" || !socketPath.test(unix)) {
      throw new Error("Invalid active jobs socket address. Restart Principia.");
    }
    const parent = await lstat(dirname(unix));
    if (!parent.isDirectory() || parent.uid !== process.getuid?.() || (parent.mode & 0o077) !== 0) {
      throw new Error("The active jobs socket directory is not private. Restart Principia.");
    }
    if (!(await lstat(unix)).isSocket()) { throw new Error("Expected a Principia Unix socket. Restart Principia."); }
    const response = await fetch("http://localhost/active-jobs", {
      unix, signal, proxy: false, redirect: "error",
      headers: { "x-principia-instance": basename(name, ".json") },
    });
    if (!response.ok) { throw new Error(`The desktop could not supply active jobs (HTTP ${response.status}).`); }
    const snapshot = await response.json() as ActiveJobsSnapshot;
    if (typeof snapshot?.complete !== "boolean" || !Number.isFinite(snapshot.capturedAt) ||
      !Array.isArray(snapshot.codex?.turns) || !Array.isArray(snapshot.processes?.agents) ||
      !Array.isArray(snapshot.telete?.queues) || !Array.isArray(snapshot.telete.errors)) {
      throw new Error("The desktop returned an invalid active jobs snapshot. Update Principia and try again.");
    }
    return snapshot;
  } catch (error) {
    if (signal.aborted) { throw new Error("The desktop did not respond within three seconds. Try again."); }
    // A crash can leave a socket with no listener. A normal shutdown can remove it during discovery.
    const { code } = object(error);
    if (code === "ENOENT" || code === "ECONNREFUSED") { return; }
    throw error;
  }
};

const withTitles = (profile: string, snapshot: ActiveJobsSnapshot): ActiveJobsSnapshot => {
  const { codex, telete } = snapshot;
  const ids = new Set<string>();
  for (const { chatId } of codex.turns) {
    if (chatId) { ids.add(chatId); }
  }
  for (const { running, waiting } of telete.queues) {
    for (const { threadId } of [...running, ...waiting]) {
      if (threadId) { ids.add(threadId); }
    }
  }
  const titles = chatTitles(profile, ids);
  const titled = (job: TeleteJob) => ({ ...job, title: titles.get(job.threadId ?? "") });
  const turns = codex.turns.map(turn => ({ ...turn, title: titles.get(turn.chatId ?? "") }));
  const queues = telete.queues.map(queue => ({
    ...queue, running: queue.running.map(titled), waiting: queue.waiting.map(titled),
  }));
  return { ...snapshot, codex: { ...codex, turns }, telete: { ...telete, queues } };
};

export const activeJobs = async (profile: string): Promise<ActiveJobsSnapshot> => {
  const directory = activeJobsDirectory(profile);
  const names = await endpoints(directory);
  const signal = AbortSignal.timeout(timeoutMs);
  const replies = await Promise.all(names.map(name => readInstance(directory, name, signal)));
  const live = replies.filter(reply => reply !== undefined);
  if (live.length === 0) { throw unavailable(); }
  if (live.length > 1) {
    throw new Error("Multiple Principia desktops are running for this profile. Leave one open and try again.");
  }
  return withTitles(profile, live[0]);
};
