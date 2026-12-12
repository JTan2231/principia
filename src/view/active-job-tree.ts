import type { ActiveTurn, AgentProcess, CodexJobs } from "#src/shared/active-jobs";
import type { ActivityQueue, TeleteDashboardSnapshot } from "#src/shared/telete-dashboard";
import type { CiStatusTone } from "./ci-run-status";
import type { DeepReadonly } from "#src/shared/readonly";
import { displayName } from "./conversation";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { jobRow } from "./telete-rows";

interface JobNode extends Pick<ActiveTurn, "activity" | "message"> {
  readonly id: string;
  readonly title: string;
  readonly type: string;
  readonly details: readonly string[];
  readonly parent?: string;
  readonly status?: string;
  readonly tone?: CiStatusTone;
  readonly chatId?: string;
  readonly stale: boolean;
  readonly children: readonly JobNode[];
}

const jobKey = (stateRoot: string, id: string): string => JSON.stringify(["job", stateRoot, id]);
const turnKey = (thread: string, id: string): string => JSON.stringify(["turn", thread, id]);
const processKey = (id: string): string => `process/${id}`;
const serverKey = (pid: number): string => `server/${pid}`;

const deviceDetails = (turn: ActiveTurn): string[] => {
  const details = [];
  if (hasText(turn.deviceId)) { details.push(`Host · ${turn.deviceId}`); }
  if (hasText(turn.requesterId)) { details.push(`Sent from · ${turn.requesterId}`); }
  return details;
};

const turnNode = (turn: ActiveTurn, codex: CodexJobs, stale: boolean): JobNode => {
  const details = deviceDetails(turn);
  let parent = serverKey(codex.pid ?? 0);
  if (hasText(turn.parentTurnId)) {
    const ancestor = codex.turns.find(active => active.turnId === turn.parentTurnId && active.threadId === turn.parentThreadId);
    if (ancestor) {
      parent = turnKey(ancestor.threadId, ancestor.turnId);
    } else if (hasText(turn.parentLabel)) {
      details.push(`Parent · ${turn.parentLabel}`);
    }
  }
  return {
    activity: turn.activity, chatId: turn.chatId, children: [], details, id: turnKey(turn.threadId, turn.turnId),
    message: turn.message, parent, stale, title: displayName(), type: turn.label,
  };
};

const serverNodes = (codex: CodexJobs, stale: boolean): JobNode[] => {
  if (!isDefined(codex.pid)) { return []; }
  const { turns } = codex;
  const id = serverKey(codex.pid);
  const singleTurn = 1;
  let unit = "turns";
  if (turns.length === singleTurn) { unit = "turn"; }
  return [
    { children: [], details: [], id, stale, status: `${turns.length} active ${unit}`, title: "Codex App Server", type: "Server" },
    ...turns.map(turn => turnNode(turn, codex, stale)),
  ];
};

const queueNodes = (queue: DeepReadonly<ActivityQueue>, stale: boolean): JobNode[] => {
  const { data, repository, stateRoot } = queue;
  if (!data) { return []; }
  const repositoryName = repository.split("/").findLast(part => part.length > 0) ?? repository;
  return [...data.running, ...data.waiting].map(job => {
    const row = jobRow(job, data.attention);
    return {
      chatId: row.threadId, children: [], details: [repository, ...row.notes], id: jobKey(stateRoot, job.id),
      stale: stale || hasText(queue.error), status: row.status, title: repositoryName, tone: row.tone, type: "Telete job",
    };
  });
};

const parentDetails = (agent: AgentProcess): string[] => {
  if (hasText(agent.parentLabel)) { return [`Parent · ${agent.parentLabel}`]; }
  return [];
};

const processNode = (agent: AgentProcess, ids: ReadonlySet<string>, stale: boolean): JobNode => {
  const details = parentDetails(agent);
  let parent = "";
  if (hasText(agent.jobId) && hasText(agent.stateRoot)) {
    parent = jobKey(agent.stateRoot, agent.jobId);
    if (!ids.has(parent)) { details.push(`Telete job · ${agent.stateRoot}`); }
  } else if (isDefined(agent.serverPid)) {
    parent = serverKey(agent.serverPid);
  }
  if (isDefined(agent.parentId)) { parent = processKey(agent.parentId); }
  return { children: [], details, id: processKey(agent.id), parent, stale, title: agent.label, type: "Agent process" };
};

const jobTree = (nodes: readonly JobNode[], titles: ReadonlyMap<string, string>): JobNode[] => {
  const byId = new Map(nodes.map((node): readonly [string, JobNode & { children: JobNode[] }] => {
    const title = titles.get(node.chatId ?? "") ?? node.title;
    return [node.id, { ...node, children: [], title }];
  }));
  const roots: JobNode[] = [];
  for (const node of byId.values()) {
    const parent = byId.get(node.parent ?? "");
    (parent?.children ?? roots).push(node);
  }
  return roots;
};

const activeJobs = (snapshot: DeepReadonly<TeleteDashboardSnapshot>, disconnected: boolean, titles: ReadonlyMap<string, string>): JobNode[] => {
  const { codex, processes, queues, status } = snapshot;
  const nodes = [
    ...serverNodes(codex, disconnected || hasText(codex.error)),
    ...queues.flatMap(queue => queueNodes(queue, disconnected || status.phase === "stopped")),
  ];
  const ids = new Set(nodes.map(node => node.id));
  return jobTree([...nodes, ...processes.agents.map(agent => processNode(agent, ids, disconnected || hasText(processes.error)))], titles);
};

export { type JobNode, activeJobs };
