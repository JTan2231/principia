import { parseArgs } from "node:util";
import type { ActiveJobsSnapshot } from "../../src/shared/telete-dashboard";
import { selectProfile } from "../search/profile";
import { terminalText } from "../search/search";
import { activeJobs } from "./client";

const usage = `Usage: bun tools/active-jobs/index.ts [options]

View active turns, agent processes, and running or waiting Telete jobs.
Open Principia with the selected profile before you run this command.

  --profile PATH   Select a Principia application data directory
  --json           Write the snapshot as JSON
  -h, --help       Show this help`;

interface Row {
  text: string;
  parent?: string;
  children: Row[];
}

const time = (timestamp: number): string => {
  const date = new Date(timestamp);
  return Number.isNaN(date.valueOf()) ? "unknown" : date.toISOString();
};
const jobKey = (root: string, id: string) => JSON.stringify(["job", root, id]);
const turnKey = (thread: string, id: string) => JSON.stringify(["turn", thread, id]);
const fields = (...parts: (string | undefined)[]) => parts.filter(Boolean).join("  ");
const stale = (flag: boolean) => flag ? "[stale]" : "";

const render = ({ capturedAt, complete, codex, processes, telete }: ActiveJobsSnapshot): string => {
  const lines = [`Active jobs  ${time(capturedAt)}  ${complete ? "complete" : "incomplete"}`];
  const rows = new Map<string, Row>();
  const add = (key: string, text: string, parent?: string) => rows.set(key, { text, parent, children: [] });

  if (codex.error) { lines.push(`Warning: Codex App Server · ${codex.error}`); }
  if (processes.error) { lines.push(`Warning: Agent processes · ${processes.error}`); }
  const observed = processes.observedAt === undefined ? "unavailable" : time(processes.observedAt);
  lines.push(fields(`Agent processes  observed=${observed}`, stale(processes.stale), `Telete  ${telete.phase}`));
  for (const error of telete.errors) { lines.push(`Warning: Telete · ${error}`); }

  const server = codex.pid === undefined ? "offline" : `pid=${codex.pid}  active turns=${codex.turns.length}`;
  add("server", fields("Codex App Server", codex.connecting ? "connecting" : server, stale(codex.stale)));
  const turns = new Set(codex.turns.map(turn => turnKey(turn.threadId, turn.turnId)));
  for (const turn of codex.turns) {
    const parent = turn.parentThreadId && turn.parentTurnId && turnKey(turn.parentThreadId, turn.parentTurnId);
    const nested = parent && turns.has(parent);
    add(turnKey(turn.threadId, turn.turnId), fields(
      turn.label, turn.title, `thread=${turn.threadId}`, `turn=${turn.turnId}`,
      turn.chatId && turn.chatId !== turn.threadId ? `chat=${turn.chatId}` : undefined,
      !nested && turn.parentThreadId ? `parent thread=${turn.parentThreadId}` : undefined,
      !nested && turn.parentTurnId ? `parent=${turn.parentLabel ?? "Turn"} ${turn.parentTurnId}` : undefined,
    ), nested ? parent : "server");
  }

  let jobs = 0;
  for (const queue of telete.queues) {
    const queueKey = `queue/${queue.id}`;
    add(queueKey, fields(
      queue.repository, `queue=${queue.stateRoot}`, `observed=${time(queue.observedAt)}`, stale(queue.stale),
      queue.stale && queue.lastSuccessAt !== undefined ? `last success=${time(queue.lastSuccessAt)}` : undefined,
    ));
    if (queue.error) { lines.push(`Warning: ${queue.repository} · ${queue.error}`); }
    for (const status of ["running", "waiting"] as const) {
      for (const job of queue[status]) {
        jobs++;
        const { reason } = job;
        add(jobKey(queue.stateRoot, job.id), fields(
          status, job.title, `job=${job.id}`, `phase=${job.phase}`, job.stage && `stage=${job.stage}`,
          reason && `reason=${fields(reason.kind, reason.jobId, reason.phase, reason.stateRoot)}`,
          job.threadId && `chat=${job.threadId}`, `updated=${time(job.updatedAt)}`,
        ), queueKey);
      }
    }
  }

  for (const agent of processes.agents) {
    const job = agent.jobId && agent.stateRoot && jobKey(agent.stateRoot, agent.jobId);
    const serverParent = agent.serverPid !== undefined && agent.serverPid === codex.pid;
    const parent = agent.parentId ? `process/${agent.parentId}` : job || (serverParent ? "server" : undefined);
    add(`process/${agent.id}`, fields(
      agent.label, `pid=${agent.pid}`, `process=${agent.id}`, stale(processes.stale),
      agent.parentLabel && `parent=${agent.parentLabel}`,
      job && !rows.has(job) ? `job=${agent.jobId}  queue=${agent.stateRoot}` : undefined,
    ), parent);
  }

  const roots: Row[] = [];
  for (const row of rows.values()) {
    const parent = row.parent ? rows.get(row.parent) : undefined;
    (parent?.children ?? roots).push(row);
  }
  const print = (row: Row, indent: string) => {
    lines.push(indent + row.text);
    for (const child of row.children) { print(child, indent + "  "); }
  };
  for (const root of roots) { print(root, ""); }
  if (complete && !jobs && !codex.turns.length && !processes.agents.length) { lines.push("No active jobs."); }
  return lines.map(terminalText).join("\n");
};

const main = async () => {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      profile: { type: "string" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const snapshot = await activeJobs(await selectProfile(values.profile));
  console.log(values.json ? JSON.stringify(snapshot) : render(snapshot));
};

try {
  await main();
} catch (error) {
  console.error(`principia-active-jobs: ${terminalText(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 2;
}
