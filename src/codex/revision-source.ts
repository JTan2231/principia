/* oxlint-disable import/max-dependencies -- Revisions use the existing Codex and Ashtray request contracts. */
import type { AppRequests, AppState, AshtrayChat, ModelSpeed } from "#src/shared/rpc";
import type { AshtrayConnectionComment, AshtrayDraft } from "#src/shared/ashtray";
import type { CodexServiceOptions, ProjectInstructions } from "./service-types";
import { ashtrayDeveloperInstructions, ashtrayOutputSchema, checkedConnectionComments, originalRequest } from "./ashtray";
import { instructionMode, projectTurnInstructions } from "./project-instructions";
import { nullable, optional } from "./protocol-fields";
import { speedFromTier, tierFromSpeed } from "#src/shared/model-speed";
import type { AttachmentInput } from "./ashtray";
import type { CodexTransport } from "./transport";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Methods } from "./rpc-methods";
import type { Thread } from "./generated/v2/Thread";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";
import { projectThreadOverrides } from "./project-thread";
import { turnInput } from "./turn-start";

const revisionThreadSource = "principia-ashtray-revision";
interface ForkContext {
  readonly source: Thread;
  readonly cwd: string;
  readonly draftingInstructions: string;
  readonly lastTurnId: string;
  readonly speed?: ModelSpeed;
  readonly instructions: Readonly<ProjectInstructions> | null;
  readonly attachments: DeepReadonly<readonly AttachmentInput[]>;
}
const JSON_INDENT = 2;
type RevisionRequest = DeepReadonly<AppRequests["reviseAshtrayDraft"]["params"]>;
interface RevisionOptions {
  readonly transport: CodexTransport;
  readonly images: Pick<CodexServiceOptions["images"], "projector" | "videos">;
  readonly discardChat: (threadId: string) => Promise<void>;
  readonly rememberSpeed: (threadId: string, speed: ModelSpeed) => Promise<void>;
  readonly chatSpeeds?: CodexServiceOptions["chatSpeeds"];
  readonly ashtray?: CodexServiceOptions["ashtray"];
  readonly readAshtrayGuidelines?: CodexServiceOptions["readAshtrayGuidelines"];
  readonly readProjectInstructions?: CodexServiceOptions["readProjectInstructions"];
  readonly requireReview: (threadId: string, chat: DeepReadonly<AshtrayChat>) => Promise<void>;
  readonly findTurn: (threadId: string, clientId: string) => Promise<Turn | undefined>;
  readonly checkCwd: (source: Thread) => Promise<string>;
  readonly publish: (revisions: DeepReadonly<AppState["ashtrayRevisions"]>) => void;
  readonly promote: (threadId: string, ashtray: DeepReadonly<AshtrayChat>) => void;
}

interface RevisionSource {
  readonly expected: DeepReadonly<AshtrayChat>;
  readonly threadId: string;
  readonly draft: DeepReadonly<AshtrayDraft>;
  readonly sourceClientId: string;
  readonly comments: DeepReadonly<AshtrayConnectionComment[]>;
}
class RevisionForks {
  private readonly options: RevisionOptions;
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Revision requests use the live transport.
  public constructor(options: RevisionOptions) {
    this.options = options;
  }
  public async eligibility(threadId: string, ashtray: DeepReadonly<AshtrayChat>): Promise<void> {
    await this.options.requireReview(threadId, ashtray);
  }

  public async read({ threadId, draftName, comments }: RevisionRequest): Promise<RevisionSource> {
    const ashtray = await this.options.ashtray?.read(threadId);
    if (ashtray?.type === "ashtray-observation" || !ashtray?.draft || !hasText(ashtray.clientId)) {
      throw new Error("This chat has no saved Ashtray draft to revise.");
    }
    if (ashtray.draft.name !== draftName) {
      throw new Error("The draft changed. Review the current draft before revising.");
    }
    const checkedComments = checkedConnectionComments(ashtray.draft, comments);
    await this.eligibility(threadId, ashtray);
    return { comments: checkedComments, draft: ashtray.draft, expected: ashtray, sourceClientId: ashtray.clientId, threadId };
  }
  public async context({ threadId, sourceClientId }: RevisionSource): Promise<ForkContext> {
    const [{ thread }, turn, speed] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.options.findTurn(threadId, sourceClientId),
      this.options.chatSpeeds?.read(threadId),
    ]);
    if (turn?.status !== "completed") {
      throw new Error("Could not find the original Ashtray drafting turn.");
    }
    const [cwd, settings, attachments] = await Promise.all([
      this.options.checkCwd(thread), this.projectSettings(thread.projectId),
      this.revisionAttachments(thread, sourceClientId, turn),
    ]);
    return { ...settings, attachments, cwd, lastTurnId: turn.id, source: thread, speed };
  }
  private async revisionAttachments(
    { cwd, id }: Readonly<Pick<Thread, "cwd" | "id">>, clientId: string, turn: Turn,
  ): Promise<readonly AttachmentInput[]> {
    // The fork already includes the original files unless the drafting turn compacted them.
    const { videos } = this.options.images;
    const compacted = turn.items.some(item => item.type === "contextCompaction");
    if (compacted || videos.hasVideos(id)) {
      const original = await originalRequest({ clientId, cwd, threadId: id, turn }, videos);
      if (compacted) { return original.attachments; }
    }
    return [];
  }
  private async projectSettings(projectId: string | null): Promise<Pick<ForkContext, "draftingInstructions" | "instructions">> {
    if (!hasText(projectId)) {
      return { draftingInstructions: ashtrayDeveloperInstructions(), instructions: nullable() };
    }
    const [guidelines, instructions] = await Promise.all([
      this.options.readAshtrayGuidelines?.(projectId), this.options.readProjectInstructions?.(projectId),
    ]);
    return { draftingInstructions: ashtrayDeveloperInstructions(guidelines), instructions: nullable(instructions) };
  }
  public async fork(
    threadId: string,
    { source, cwd, draftingInstructions, instructions, lastTurnId, speed }: ForkContext,
  ): Promise<Methods["thread/fork"][1]> {
    const fork = await this.options.transport.request("thread/fork", {
      approvalPolicy: "never",
      cwd,
      ...projectThreadOverrides({ instructions, projectId: source.projectId }, draftingInstructions),
      ephemeral: false,
      excludeTurns: true,
      lastTurnId,
      model: optional(source.model),
      sandbox: "read-only",
      ...(speed && { serviceTier: tierFromSpeed(speed) }),
      threadId,
      threadSource: revisionThreadSource,
    });
    if (fork.thread.forkedFromId === threadId && fork.thread.threadSource === revisionThreadSource && fork.thread.id !== threadId) {
      await this.options.rememberSpeed(fork.thread.id, speedFromTier(fork.serviceTier));
    }
    return fork;
  }
  public async start(
    target: Readonly<{ forkId: string; clientId: string; model: string; reasoningEffort: string | null }>,
    { source, draftingInstructions, attachments, instructions }: ForkContext,
    { draft, comments, sourceClientId }: RevisionSource,
  ): Promise<Turn> {
    const { videos } = this.options.images;
    if (videos.hasVideos(source.id)) {
      await videos.fork(source.id, target.forkId, [sourceClientId]);
    }
    const prompt = [
      "Revise the Ashtray draft using the connection comments below.",
      "Match each comment's connectionId to the id of a change in the current draft.",
      "Use the current draft as the baseline. Return the complete revised draft.",
      "## Current Ashtray draft",
      JSON.stringify(draft, optional(), JSON_INDENT),
      "## Connection comments",
      JSON.stringify(comments, optional(), JSON_INDENT),
    ].join("\n\n");
    const turnInstructions = projectTurnInstructions(instructions, draftingInstructions) ?? draftingInstructions;
    const { turn } = await this.options.transport.startTurn({
      approvalPolicy: "never",
      clientUserMessageId: target.clientId,
      collaborationMode: instructionMode(target.model, source.reasoningEffort ?? target.reasoningEffort, turnInstructions),
      input: turnInput(prompt, attachments),
      outputSchema: ashtrayOutputSchema,
      sandboxPolicy: { networkAccess: false, type: "readOnly" },
      summary: "auto",
      threadId: target.forkId,
    }, { chatId: source.id, label: "Ashtray revision" });
    return turn;
  }
}
export { RevisionForks, type RevisionOptions, type RevisionRequest, type RevisionSource, revisionThreadSource };
