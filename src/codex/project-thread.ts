import type { CodexServiceOptions, ProjectInstructions } from "./service-types";
import type { ModelSpeed, ProjectFolder } from "#src/shared/rpc";
import { nullable, optional } from "./protocol-fields";
import type { CodexTransport } from "./transport";
import type { Methods } from "./rpc-methods";
import { ashtrayScope } from "#src/profile/locations";
import { hasText } from "#src/shared/text";
import { projectInstructionOverrides } from "./project-instructions";
import { tierFromSpeed } from "#src/shared/model-speed";
import { verifyThreadFolder } from "./projects";

type Transport = Readonly<Pick<CodexTransport, "request">>;
type ResumeParams = Readonly<Methods["thread/resume"][0]>;
type Resumed = Methods["thread/resume"][1];
type Created = Methods["thread/start"][1] | Methods["thread/fork"][1];
const UNLOAD_WAIT_MS = 5000;
const UNLOAD_POLL_MS = 50;

/* oxlint-disable eslint/no-await-in-loop -- Wait for each Codex unload check or resume attempt before trying again. */
const resetProjectThread = async (transport: Transport, threadId: string, empty: boolean): Promise<void> => {
  // The pinned server persists a fresh paginated thread when a read includes its turns.
  const { thread } = await transport.request("thread/read", { includeTurns: empty, threadId });
  if (thread.status.type === "active") {
    throw new Error("This chat already has an active turn.");
  }
  const deadline = Date.now() + UNLOAD_WAIT_MS;
  do {
    const { status } = await transport.request("thread/unsubscribe", { threadId });
    if (status === "notLoaded") {
      return;
    }
    await Bun.sleep(UNLOAD_POLL_MS);
  } while (Date.now() < deadline);
  throw new Error("Codex could not reload this chat's project instructions. Try sending the message again.");
};

const resumeProjectThread = async (
  transport: Transport,
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The pinned request type contains recursive JSON.
  params: ResumeParams,
): Promise<Resumed> => {
  const deadline = Date.now() + UNLOAD_WAIT_MS;
  const closingMessages = new Set([
    `thread ${params.threadId} is closing; retry thread/resume after the thread is closed`,
    `thread ${params.threadId} is closing; retry after the thread is closed`,
  ]);
  for (;;) {
    try {
      return await transport.request("thread/resume", params);
    } catch (error) {
      // The load guard can remain set briefly after unsubscribe reports "notLoaded".
      if (!(error instanceof Error) || !closingMessages.has(error.message) ||
        Date.now() >= deadline) {
        throw error;
      }
      await Bun.sleep(UNLOAD_POLL_MS);
    }
  }
};

/* oxlint-enable eslint/no-await-in-loop */

interface ProjectThreadSettings {
  readonly projectId: string | null | undefined;
  readonly instructions: Readonly<ProjectInstructions> | null;
  readonly ashtrayWrite?: boolean;
}

// Codex passes the parent thread configuration to delegated agents.
// Keep the source project's store when the turn uses a CI worktree.
const projectThreadOverrides = (
  { projectId, instructions, ashtrayWrite }: ProjectThreadSettings,
  workflow?: string,
): ReturnType<typeof projectInstructionOverrides> => {
  const project = projectInstructionOverrides(hasText(projectId), instructions, workflow);
  let access = "read";
  if (ashtrayWrite === true) { access = "write"; }
  return {
    ...project,
    config: {
      ...project.config,
      "mcp_servers.ashtray.env.PRINCIPIA_ASHTRAY_ACCESS": access,
      "mcp_servers.ashtray.env.PRINCIPIA_ASHTRAY_SCOPE": ashtrayScope(projectId),
      thread_unload_delay_secs: 0,
    },
  };
};

class ProjectThreads {
  private readonly applied = new Map<string, { mode: ProjectInstructions["mode"] | "default"; ashtrayWrite: boolean; projectId: string | null }>();
  private readonly transport: Transport;
  private readonly read: CodexServiceOptions["readProjectInstructions"];

  public constructor(transport: Transport, read: CodexServiceOptions["readProjectInstructions"]) {
    this.transport = transport;
    this.read = read;
  }

  public async instructions(projectId?: string | null): Promise<ProjectInstructions | null> {
    if (hasText(projectId)) {
      return nullable(await this.read?.(projectId));
    }
    return nullable();
  }

  public remember(threadId: string, { instructions, ashtrayWrite = false, projectId }: ProjectThreadSettings): void {
    this.applied.set(threadId, { ashtrayWrite, mode: instructions?.mode ?? "default", projectId: nullable(projectId) });
  }

  public forget(threadId: string): void {
    this.applied.delete(threadId);
  }

  public clear(): void {
    this.applied.clear();
  }

  public requiresReload(threadId: string, { instructions, ashtrayWrite = false, projectId }: ProjectThreadSettings): boolean {
    const applied = this.applied.get(threadId);
    if (!applied) { return Boolean(instructions); }
    return applied.projectId !== nullable(projectId) || applied.ashtrayWrite !== ashtrayWrite || applied.mode !== (instructions?.mode ?? "default");
  }

  public async create({
    ashtrayWrite, cwd, developerInstructions, effort, folder, fork, instructions, model, speed,
  }: Readonly<{
    ashtrayWrite?: boolean; cwd: string; developerInstructions?: string; folder?: Readonly<ProjectFolder>; fork?: Readonly<{ threadId: string; lastTurnId: string }>;
    instructions: Readonly<ProjectInstructions> | null; effort?: string | null; model?: string; speed?: ModelSpeed;
  }>): Promise<Created> {
    const settings = { ashtrayWrite, instructions, projectId: folder?.id };
    const project = projectThreadOverrides(settings, developerInstructions);
    const params = {
      ...project,
      approvalPolicy: "never" as const,
      config: { ...project.config, ...(hasText(effort) && { model_reasoning_effort: effort }) },
      cwd,
      ephemeral: false,
      model,
      sandbox: "read-only" as const,
      ...(speed && { serviceTier: tierFromSpeed(speed) }),
    };
    const create = async (): Promise<Created> => {
      if (fork) {
        return this.transport.request("thread/fork", { ...params, ...fork, excludeTurns: true });
      }
      return this.transport.request("thread/start", { ...params, projectId: folder?.id });
    };
    const result = await create();
    const { thread } = result;
    verifyThreadFolder({ cwd: result.cwd, projectId: thread.projectId }, folder, "Codex could not assign the new chat to the project.");
    this.remember(thread.id, settings);
    return result;
  }

  public async resume(threadId: string, {
    cwd, fresh, speed, workflow, ...settings
  }: ProjectThreadSettings & Readonly<{
    cwd?: string;
    fresh?: Readonly<{ model: string | null; reasoningEffort: string | null }>;
    speed?: ModelSpeed;
    workflow?: string;
  }>): Promise<Resumed> {
    const params: ResumeParams = {
      approvalPolicy: "never",
      cwd,
      excludeTurns: true,
      sandbox: "read-only",
      ...(speed && { serviceTier: tierFromSpeed(speed) }),
      threadId,
      ...projectThreadOverrides(settings, workflow),
    };
    if (!this.requiresReload(threadId, settings)) {
      return this.transport.request("thread/resume", params);
    }
    await resetProjectThread(this.transport, threadId, Boolean(fresh));
    return resumeProjectThread(this.transport, {
      ...params,
      ...(fresh && { model: optional(fresh.model) }),
      ...(hasText(fresh?.reasoningEffort) && { config: { ...params.config, model_reasoning_effort: fresh.reasoningEffort } }),
    });
  }
}

export { type ProjectThreadSettings, ProjectThreads, projectThreadOverrides };
