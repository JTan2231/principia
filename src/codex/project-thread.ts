import type { CodexServiceOptions, ProjectInstructions } from "./service-types";
import type { ModelSpeed, ProjectFolder } from "#src/shared/rpc";
import { nullable, optional } from "./protocol-fields";
import type { CodexTransport } from "./transport";
import type { Methods } from "./rpc-methods";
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

const ashtrayConfig = (write = false): Record<string, string | number> => {
  let access = "read";
  if (write) { access = "write"; }
  return { "mcp_servers.ashtray.env.PRINCIPIA_ASHTRAY_ACCESS": access, thread_unload_delay_secs: 0 };
};

class ProjectThreads {
  private readonly applied = new Map<string, { mode: ProjectInstructions["mode"] | "default"; ashtrayWrite: boolean }>();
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

  public remember(threadId: string, instructions: Readonly<ProjectInstructions> | null, ashtrayWrite = false): void {
    this.applied.set(threadId, { ashtrayWrite, mode: instructions?.mode ?? "default" });
  }

  public forget(threadId: string): void {
    this.applied.delete(threadId);
  }

  public clear(): void {
    this.applied.clear();
  }

  public requiresReload(threadId: string, instructions: Readonly<ProjectInstructions> | null, ashtrayWrite = false): boolean {
    const applied = this.applied.get(threadId);
    if (!applied) { return Boolean(instructions); }
    return applied.ashtrayWrite !== ashtrayWrite || applied.mode !== (instructions?.mode ?? "default");
  }

  public async create({
    ashtrayWrite, cwd, developerInstructions, effort, folder, fork, instructions, model, speed,
  }: Readonly<{
    ashtrayWrite?: boolean; cwd: string; developerInstructions?: string; folder?: Readonly<ProjectFolder>; fork?: Readonly<{ threadId: string; lastTurnId: string }>;
    instructions: Readonly<ProjectInstructions> | null; effort?: string | null; model?: string; speed?: ModelSpeed;
  }>): Promise<Created> {
    const project = projectInstructionOverrides(Boolean(folder), instructions, developerInstructions);
    const params = {
      ...project,
      approvalPolicy: "never" as const,
      config: { ...project.config, ...ashtrayConfig(ashtrayWrite), ...(hasText(effort) && { model_reasoning_effort: effort }) },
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
    this.remember(thread.id, instructions, ashtrayWrite);
    return result;
  }

  public async resume(threadId: string, {
    ashtrayWrite, cwd, fresh, instructions, linked, speed, workflow,
  }: Readonly<{
    ashtrayWrite?: boolean;
    cwd?: string;
    fresh?: Readonly<{ model: string | null; reasoningEffort: string | null }>;
    instructions: Readonly<ProjectInstructions> | null;
    linked: boolean;
    speed?: ModelSpeed;
    workflow?: string;
  }>): Promise<Resumed> {
    const project = projectInstructionOverrides(linked, instructions, workflow);
    const params: ResumeParams = {
      approvalPolicy: "never",
      cwd,
      excludeTurns: true,
      sandbox: "read-only",
      ...(speed && { serviceTier: tierFromSpeed(speed) }),
      threadId,
      ...project,
      config: { ...project.config, ...ashtrayConfig(ashtrayWrite) },
    };
    if (!this.requiresReload(threadId, instructions, ashtrayWrite)) {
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

export { ProjectThreads };
