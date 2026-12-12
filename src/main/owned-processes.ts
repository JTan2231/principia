import type { AgentProcess, ProcessObservation } from "#src/shared/active-jobs";
import { agentLabels, codexNames, sampleProcesses } from "./macos-processes";
import type { ProcessSample } from "./macos-processes";
import { isDefined } from "#src/shared/optional";
import { isNamingHelper } from "#src/codex/server-process";

interface JobProcessRoot {
  readonly pid: number;
  readonly started: string;
  readonly stateRoot: string;
  readonly jobId: string;
}

interface Origin {
  readonly server?: Readonly<Pick<ProcessSample, "id" | "pid">>;
  readonly jobId?: string;
  readonly stateRoot?: string;
}

interface TracedProcess {
  readonly process: ProcessSample;
  readonly origin: Origin;
  readonly parent?: string;
}

type Lookup<Key, Value> = Readonly<Pick<ReadonlyMap<Key, Value>, "get">>;

interface Roots {
  readonly jobs: Lookup<number, JobProcessRoot>;
  readonly server?: ProcessSample;
}

const processOrder = (samples: readonly ProcessSample[]): ProcessSample[] => {
  const present = new Set(samples.map(({ pid }) => pid));
  const ordered = samples.filter(({ pid, ppid }) => pid === ppid || !present.has(ppid));
  const children = Map.groupBy(samples.filter(({ pid, ppid }) => ppid !== pid), ({ ppid }) => ppid);
  // Array iteration includes each generation appended after its parents.
  for (const parent of ordered) {
    ordered.push(...(children.get(parent.pid) ?? []));
  }
  return ordered;
};

const originFor = (sample: ProcessSample, roots: Roots, inherited?: Origin): Origin | undefined => {
  const root = roots.jobs.get(sample.pid);
  if (root?.started === sample.started) {
    return { jobId: root.jobId, stateRoot: root.stateRoot };
  }
  if (sample.id === roots.server?.id) {
    return { server: { id: sample.id, pid: sample.pid } };
  }
  if (sample.pid === process.pid) {
    return {};
  }
  // A Telete supervisor can run work from other submitters in the same queue.
  if (sample.name === "telete") {
    // oxlint-disable-next-line eslint/no-undefined -- Queue membership needs its own launch evidence.
    return undefined;
  }
  return inherited;
};

const traceProcesses = (ordered: readonly ProcessSample[], previous: Lookup<string, Origin>, roots: Roots): TracedProcess[] => {
  const live = new Map<number, TracedProcess>();
  for (const sample of ordered) {
    const parent = live.get(sample.ppid);
    const origin = originFor(sample, roots, parent?.origin ?? previous.get(sample.id));
    if (origin) {
      const entry: TracedProcess = { origin, process: sample };
      if (origin === parent?.origin) {
        live.set(sample.pid, { ...entry, parent: parent.process.id });
      } else {
        live.set(sample.pid, entry);
      }
    }
  }
  return [...live.values()];
};

interface AgentParent {
  readonly id: string;
  readonly label: string;
}

interface ProcessLabels {
  readonly labels: Lookup<string, string>;
  readonly previousParents: Lookup<string, AgentParent>;
  readonly server?: ProcessSample;
}

const launchParent = (entry: TracedProcess, state: ProcessLabels, parents: Lookup<string, AgentParent>): AgentParent | undefined => {
  const prior = state.previousParents.get(entry.process.id);
  if (!isDefined(entry.parent)) {
    return prior;
  }
  const label = state.labels.get(entry.parent);
  if (isDefined(label)) {
    const [pid] = entry.parent.split("@");
    return { id: entry.parent, label: `${label} · PID ${pid}` };
  }
  if (prior && !isDefined(state.labels.get(prior.id))) {
    return prior;
  }
  return parents.get(entry.parent) ?? prior;
};

const parentContext = (parent: AgentParent | undefined, entry: TracedProcess, state: ProcessLabels): Pick<AgentProcess, "parentId" | "parentLabel" | "serverPid"> => {
  const context: { parentId?: string; parentLabel?: string; serverPid?: number } = {};
  if (parent) {
    if (isDefined(state.labels.get(parent.id))) {
      context.parentId = parent.id;
    } else {
      context.parentLabel = parent.label;
    }
  }
  const { server } = entry.origin;
  if (isDefined(server) && server.id === state.server?.id) {
    context.serverPid = server.pid;
  } else if (!parent && isDefined(server) && server.id !== entry.process.id) {
    context.parentLabel = `Codex App Server · PID ${server.pid}`;
  }
  return context;
};

const agentRows = (entry: TracedProcess, state: ProcessLabels, parent?: AgentParent): AgentProcess[] => {
  const { origin, process: { id, pid } } = entry;
  const label = state.labels.get(id);
  if (isDefined(label)) {
    return [{ ...parentContext(parent, entry, state), id, jobId: origin.jobId, label, pid, stateRoot: origin.stateRoot }];
  }
  return [];
};

const visibleAgents = (traced: readonly TracedProcess[], state: ProcessLabels): { agents: AgentProcess[]; parents: Map<string, AgentParent> } => {
  const parents = new Map<string, AgentParent>();
  const agents = traced.flatMap((entry) => {
    const parent = launchParent(entry, state, parents);
    if (parent) {
      parents.set(entry.process.id, parent);
    }
    return agentRows(entry, state, parent);
  });
  return { agents, parents };
};

class OwnedProcesses {
  private origins = new Map<string, Origin>();
  private parents = new Map<string, AgentParent>();
  private last: ProcessObservation = { agents: [] };

  private pending: Promise<ProcessObservation> = Promise.resolve(this.last);

  public async observe(serverPid: number | undefined, roots: readonly JobProcessRoot[]): Promise<ProcessObservation> {
    this.pending = this.observeNext(this.pending, serverPid, roots);
    return this.pending;
  }

  private async observeNext(previous: Readonly<Promise<ProcessObservation>>, serverPid: number | undefined, roots: readonly JobProcessRoot[]): Promise<ProcessObservation> {
    await previous;
    try {
      return await this.refresh(serverPid, roots);
    } catch (error) {
      if (error instanceof Error) {
        return { ...this.last, error: error.message };
      }
      return { ...this.last, error: "Could not observe agent processes." };
    }
  }

  private async refresh(serverPid: number | undefined, roots: readonly JobProcessRoot[]): Promise<ProcessObservation> {
    const ordered = processOrder(await sampleProcesses());
    const server = ordered.find((sample) => sample.pid === serverPid && sample.ppid === process.pid && codexNames.has(sample.name));
    const traced = traceProcesses(ordered, this.origins, { jobs: new Map(roots.map((root) => [root.pid, root])), server });
    const samples = traced.map((entry) => entry.process)
      .filter(({ id, pid, ppid }) => id !== server?.id && !(ppid === process.pid && isNamingHelper(pid)));
    const labels = await agentLabels(samples);
    const { agents, parents } = visibleAgents(traced, { labels, previousParents: this.parents, server });
    this.origins = new Map(traced.map((entry) => [entry.process.id, entry.origin]));
    this.parents = parents;
    this.last = { agents, observedAt: Date.now() };
    return this.last;
  }
}

export { OwnedProcesses, type JobProcessRoot };
