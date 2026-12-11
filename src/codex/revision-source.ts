/* oxlint-disable import/max-dependencies -- Revisions use the existing Codex and Ashtray request contracts. */
import type { AppRequests, AppState, AshtrayChat, ModelSpeed } from "#src/shared/rpc";
import type { AshtrayConnectionComment, AshtrayDraft } from "#src/shared/ashtray";
import type { CodexServiceOptions, ProjectInstructions } from "./service-types";
import { ashtrayDeveloperInstructions, ashtrayOutputSchema, originalRequest } from "./ashtray";
import { instructionMode, projectInstructionOverrides, projectTurnInstructions } from "./project-instructions";
import { nullable, optional } from "./protocol-fields";
import { speedFromTier, tierFromSpeed } from "#src/shared/model-speed";
import type { CodexTransport } from "./transport";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ImageInput } from "./ashtray";
import type { Methods } from "./rpc-methods";
import type { Thread } from "./generated/v2/Thread";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";

const LAST_ITEM = -1;
const revisionThreadSource = "principia-ashtray-revision";
interface ForkContext {
  readonly source: Thread;
  readonly cwd: string;
  readonly guidelines: string | null | undefined;
  readonly lastTurnId: string;
  readonly speed?: ModelSpeed;
  readonly instructions: Readonly<ProjectInstructions> | null;
  readonly imageInputs: DeepReadonly<readonly ImageInput[]>;
}
const JSON_INDENT = 2;
type RevisionRequest = AppRequests["reviseAshtrayDraft"]["params"];
interface RevisionOptions {
  readonly transport: CodexTransport;
  readonly images: Pick<CodexServiceOptions["images"], "projector">;
  readonly rememberSpeed: (threadId: string, speed: ModelSpeed) => Promise<void>;
  readonly chatSpeeds?: CodexServiceOptions["chatSpeeds"];
  readonly ashtray?: CodexServiceOptions["ashtray"];
  readonly readAshtrayGuidelines?: CodexServiceOptions["readAshtrayGuidelines"];
  readonly readProjectInstructions?: CodexServiceOptions["readProjectInstructions"];
  readonly findTurn: (threadId: string, clientId: string) => Promise<Turn | undefined>;
  readonly checkCwd: (source: Thread) => Promise<string>;
  readonly publish: (revisions: DeepReadonly<AppState["ashtrayRevisions"]>) => void;
  readonly promote: (threadId: string, ashtray: DeepReadonly<AshtrayChat>) => void;
}
const checkedText = (text: string): string => {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("Enter a comment for each selected connection.");
  }
  return trimmed;
};
const revisionComments = (
  draft: DeepReadonly<AshtrayDraft>,
  comments: DeepReadonly<readonly AshtrayConnectionComment[]>,
): AshtrayConnectionComment[] => {
  if (comments.length === 0) {
    throw new Error("Enter at least one connection comment.");
  }
  const connections = new Set(draft.changes.map(({ id }) => id));
  const commented = new Set<number>();
  return comments.map(({ connectionId, text }) => {
    if (!connections.has(connectionId)) {
      throw new Error("A comment refers to a connection outside the current draft.");
    }
    if (commented.has(connectionId)) {
      throw new Error("A draft connection has more than one comment.");
    }
    commented.add(connectionId);
    return { connectionId, text: checkedText(text) };
  });
};

interface RevisionSource {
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
    const lastImplementation = ashtray.implementationClientIds?.at(LAST_ITEM);
    if (!hasText(lastImplementation)) {
      return;
    }
    const turn = await this.options.findTurn(threadId, lastImplementation);
    if (turn?.status === "inProgress" || (turn?.status === "completed" && ashtray.permissions !== "read-only")) {
      throw new Error("This Ashtray draft has already been approved for implementation.");
    }
  }

  public async read({ threadId, draftName, comments }: DeepReadonly<RevisionRequest>): Promise<RevisionSource> {
    const ashtray = await this.options.ashtray?.read(threadId);
    if (ashtray?.type === "ashtray-observation" || !ashtray?.draft || !hasText(ashtray.clientId)) {
      throw new Error("This chat has no saved Ashtray draft to revise.");
    }
    if (ashtray.draft.name !== draftName) {
      throw new Error("The draft changed. Review the current draft before revising.");
    }
    const checkedComments = revisionComments(ashtray.draft, comments);
    await this.eligibility(threadId, ashtray);
    return { comments: checkedComments, draft: ashtray.draft, sourceClientId: ashtray.clientId, threadId };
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
    // A fork ends at the drafting turn. Compaction inside that turn can remove the source pixels.
    let imageInputs: readonly ImageInput[] = [];
    if (turn.items.some((item) => item.type === "contextCompaction")) {
      ({ imageInputs } = originalRequest(turn, sourceClientId, thread.cwd));
    }
    const [cwd, settings] = await Promise.all([
      this.options.checkCwd(thread), this.projectSettings(thread.projectId),
    ]);
    return { ...settings, cwd, imageInputs, lastTurnId: turn.id, source: thread, speed };
  }
  private async projectSettings(projectId: string | null): Promise<Pick<ForkContext, "guidelines" | "instructions">> {
    if (!hasText(projectId)) {
      return { guidelines: optional(), instructions: nullable() };
    }
    const [guidelines, instructions] = await Promise.all([
      this.options.readAshtrayGuidelines?.(projectId), this.options.readProjectInstructions?.(projectId),
    ]);
    return { guidelines, instructions: nullable(instructions) };
  }
  public async fork(
    threadId: string,
    { source, cwd, instructions, lastTurnId, speed }: ForkContext,
  ): Promise<Methods["thread/fork"][1]> {
    const fork = await this.options.transport.request("thread/fork", {
      approvalPolicy: "never",
      cwd,
      ...projectInstructionOverrides(hasText(source.projectId), instructions, ashtrayDeveloperInstructions),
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
    { source, guidelines, imageInputs, instructions }: ForkContext,
    { draft, comments }: RevisionSource,
  ): Promise<Turn> {
    const prompt = [
      "Revise the Ashtray draft using the connection comments below.",
      "Match each comment's connectionId to the id of a change in the current draft.",
      "Use the current draft as the baseline. Return the complete revised draft.",
      "## Current Ashtray draft",
      JSON.stringify(draft, optional(), JSON_INDENT),
      "## Connection comments",
      JSON.stringify(comments, optional(), JSON_INDENT),
    ].join("\n\n");
    const turnInstructions = instructions && projectTurnInstructions(instructions, ashtrayDeveloperInstructions);
    let mode: Pick<Methods["turn/start"][0], "model" | "effort" | "collaborationMode"> = {
      effort: optional(source.reasoningEffort), model: optional(source.model),
    };
    if (hasText(turnInstructions)) {
      mode = { collaborationMode: instructionMode(target.model, source.reasoningEffort ?? target.reasoningEffort, turnInstructions) };
    }
    const { turn } = await this.options.transport.startTurn({
      approvalPolicy: "never",
      clientUserMessageId: target.clientId,
      ...mode,
      input: [{ text: prompt, text_elements: [], type: "text" }, ...imageInputs],
      outputSchema: ashtrayOutputSchema(guidelines),
      sandboxPolicy: { networkAccess: false, type: "readOnly" },
      summary: "auto",
      threadId: target.forkId,
    }, { chatId: source.id, label: "Ashtray revision" });
    return turn;
  }
}
export { RevisionForks, type RevisionOptions, type RevisionRequest, type RevisionSource, revisionThreadSource };
