import type { ActiveJobsSnapshot, ActiveQueue, ActivityJob, TeleteDashboardSnapshot, TeleteJob } from "#src/shared/telete-dashboard";
import { activeJobsDirectory, socketName, socketPrefix } from "#src/profile/locations";
import { createFile, privateMode } from "#src/filesystem/write";
import { privateDirectory, removeTemporaryDirectory, temporaryDirectory } from "#src/filesystem/directories";
import type { DeepReadonly } from "#src/shared/readonly";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";
import { rm } from "node:fs/promises";

// Publish only the resolved chat link. An origin can still refer to a deleted chat.
const job = ({ id, phase, reason, stage, threadId, updatedAt }: DeepReadonly<ActivityJob>): TeleteJob =>
  ({ id, phase, reason, stage, threadId, updatedAt });

const report = ({ codex, processes, queues, status }: DeepReadonly<TeleteDashboardSnapshot>): ActiveJobsSnapshot => {
  const { errors, phase } = status;
  const active = queues.flatMap(({ data, error, id, lastSuccessAt, observedAt, repository, stateRoot }): ActiveQueue[] => {
    const running = data?.running.map(job) ?? [];
    const waiting = data?.waiting.map(job) ?? [];
    if (running.length === 0 && waiting.length === 0 && !hasText(error)) { return []; }
    return [{
      error, id, lastSuccessAt, observedAt, repository, running, stale: phase === "stopped" || hasText(error), stateRoot, waiting,
    }];
  });
  const codexStale = codex.connecting === true || hasText(codex.error) || !isDefined(codex.pid);
  const processesStale = hasText(processes.error) || !isDefined(processes.observedAt);
  const teleteComplete = phase === "complete" && errors.length === 0 && active.every((queue: DeepReadonly<ActiveQueue>) => !queue.stale);
  return {
    capturedAt: Date.now(),
    codex: { ...codex, stale: codexStale },
    complete: !codexStale && !processesStale && teleteComplete,
    processes: { ...processes, stale: processesStale },
    telete: { errors, phase, queues: active },
  };
};

type Snapshot = () => TeleteDashboardSnapshot;
type Close = () => Promise<void>;

const listen = (unix: string, instance: string, snapshot: Snapshot): Bun.Server<unknown> => Bun.serve({
  development: false,
  fetch(request: DeepReadonly<Pick<Request, "method" | "headers">>): Response {
    if (request.method !== "GET" || request.headers.get("x-principia-instance") !== instance) {
      return Response.error();
    }
    return Response.json(report(snapshot()));
  },
  unix,
});

const address = async (profile: string): Promise<{ directory: string; instance: string; file: string; unix: string }> => {
  await privateDirectory(activeJobsDirectory(profile));
  // Keep the socket path short enough for macOS even for a deeply nested profile.
  const directory = await temporaryDirectory(socketPrefix);
  const instance = crypto.randomUUID();
  const file = nodePath.join(activeJobsDirectory(profile), `${instance}.json`);
  return { directory, file, instance, unix: nodePath.join(directory, socketName) };
};

const publish = async (profile: string, snapshot: Snapshot): Promise<Close> => {
  const { directory, file, instance, unix } = await address(profile);
  const endpoint: { published?: boolean; server?: Bun.Server<unknown> } = {};
  const close = async (): Promise<void> => {
    try {
      await endpoint.server?.stop(true);
    } finally {
      await Promise.all([
        endpoint.published === true && rm(file, { force: true }),
        removeTemporaryDirectory(directory),
      ]);
    }
  };
  try {
    endpoint.server = listen(unix, instance, snapshot);
    await createFile(file, JSON.stringify({ unix }), privateMode);
    endpoint.published = true;
    return close;
  } catch (error) {
    await close();
    throw error;
  }
};

const serveActiveJobs = async (profile: string, snapshot: Snapshot): Promise<Close | undefined> => {
  try {
    return await publish(profile, snapshot);
  } catch (error) {
    // Keep the desktop monitor and Codex available if socket setup fails.
    process.stderr.write(`Could not publish active jobs: ${String(error)}\n`);
    // oxlint-disable-next-line eslint/no-undefined -- No server remains to close.
    return undefined;
  }
};

export { serveActiveJobs };
