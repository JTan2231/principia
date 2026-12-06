import type { AppRequests, AppState, AshtrayChat } from "#src/shared/rpc";
import type { AshtrayCellComment, AshtrayDraft } from "#src/shared/ashtray";
import { ashtrayDeveloperInstructions, ashtrayOutputSchema, originalRequest } from "./ashtray";
import type { CodexServiceOptions } from "./service-types";
import type { CodexTransport } from "./transport";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ImageInput } from "./ashtray";
import type { Thread } from "./generated/v2/Thread";
import type { Turn } from "./generated/v2/Turn";
import { ashtrayCellKey } from "#src/shared/ashtray";
import { hasText } from "#src/shared/text";
import { optional } from "./protocol-fields";

const LAST_ITEM = -1;
interface ForkContext {
  readonly source: Thread;
  readonly cwd: string;
  readonly guidelines: string | null | undefined;
  readonly lastTurnId: string;
  readonly imageInputs: DeepReadonly<readonly ImageInput[]>;
}
const JSON_INDENT = 2;
type RevisionRequest = AppRequests["reviseAshtrayDraft"]["params"];
interface RevisionOptions {
  readonly transport: CodexTransport;
  readonly images: Pick<CodexServiceOptions["images"], "projector">;
  readonly ashtray?: CodexServiceOptions["ashtray"];
  readonly readAshtrayGuidelines?: () => Promise<string | null>;
  readonly findTurn: (threadId: string, clientId: string) => Promise<Turn | undefined>;
  readonly checkCwd: (source: Thread) => Promise<string>;
  readonly publish: (revisions: DeepReadonly<AppState["ashtrayRevisions"]>) => void;
  readonly promote: (threadId: string, ashtray: DeepReadonly<AshtrayChat>) => void;
}
const checkedText = (text: string): string => {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("Enter a comment for each selected cell.");
  }
  return trimmed;
};
const revisionComments = (
  draft: DeepReadonly<AshtrayDraft>,
  comments: DeepReadonly<readonly AshtrayCellComment[]>,
): AshtrayCellComment[] => {
  const cells = new Set<string>();
  if (comments.length === 0) {
    throw new Error("Enter at least one cell comment.");
  }
  return comments.map(({ layer, kind, pair, text }) => {
    const [first, second] = pair.toSorted();
    if (!draft.layers.includes(layer) || !draft.systems.includes(first) || !draft.systems.includes(second)) {
      throw new Error("A comment refers to a cell outside the current draft.");
    }
    const key = ashtrayCellKey({ kind, layer, pair });
    if (cells.has(key)) {
      throw new Error("A draft cell has more than one comment.");
    }
    cells.add(key);
    const trimmed = checkedText(text);
    return { kind, layer, pair: [first, second], text: trimmed };
  });
};

interface RevisionSource {
  readonly threadId: string;
  readonly draft: DeepReadonly<AshtrayDraft>;
  readonly sourceClientId: string;
  readonly comments: DeepReadonly<AshtrayCellComment[]>;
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
    if (!ashtray?.draft || !hasText(ashtray.clientId)) {
      throw new Error("This chat has no saved Ashtray draft to revise.");
    }
    if (ashtray.draft.name !== draftName) {
      throw new Error("The draft changed. Review the current draft before revising.");
    }
    const cells = revisionComments(ashtray.draft, comments);
    await this.eligibility(threadId, ashtray);
    return { comments: cells, draft: ashtray.draft, sourceClientId: ashtray.clientId, threadId };
  }
  public async context({ threadId, sourceClientId }: RevisionSource): Promise<ForkContext> {
    const [{ thread }, turn, guidelines] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.options.findTurn(threadId, sourceClientId),
      this.options.readAshtrayGuidelines?.(),
    ]);
    if (turn?.status !== "completed") {
      throw new Error("Could not find the original Ashtray drafting turn.");
    }
    // A fork ends at the drafting turn. Compaction inside that turn can remove the source pixels.
    let imageInputs: readonly ImageInput[] = [];
    if (turn.items.some((item) => item.type === "contextCompaction")) {
      ({ imageInputs } = originalRequest(turn, sourceClientId, thread.cwd));
    }
    return { cwd: await this.options.checkCwd(thread), guidelines, imageInputs, lastTurnId: turn.id, source: thread };
  }
  public async fork(
    threadId: string,
    { source, cwd, lastTurnId }: ForkContext,
  ): Promise<{ thread: Thread; cwd: string }> {
    return this.options.transport.request("thread/fork", {
      approvalPolicy: "never",
      cwd,
      developerInstructions: ashtrayDeveloperInstructions,
      ephemeral: true,
      excludeTurns: true,
      lastTurnId,
      model: optional(source.model),
      sandbox: "read-only",
      threadId,
    });
  }
  public async start(
    target: Readonly<{ forkId: string; clientId: string }>,
    { source, guidelines, imageInputs }: ForkContext,
    { draft, comments }: RevisionSource,
  ): Promise<Turn> {
    const prompt = [
      "Revise the Ashtray draft using the cell comments below.",
      "Use the current draft as the baseline. Return the complete revised draft.",
      "## Current Ashtray draft",
      JSON.stringify(draft, optional(), JSON_INDENT),
      "## Cell comments",
      JSON.stringify(comments, optional(), JSON_INDENT),
    ].join("\n\n");
    const { turn } = await this.options.transport.request("turn/start", {
      approvalPolicy: "never",
      clientUserMessageId: target.clientId,
      effort: optional(source.reasoningEffort),
      input: [{ text: prompt, text_elements: [], type: "text" }, ...imageInputs],
      model: optional(source.model),
      outputSchema: ashtrayOutputSchema(guidelines),
      sandboxPolicy: { networkAccess: false, type: "readOnly" },
      summary: "auto",
      threadId: target.forkId,
    });
    return turn;
  }
}
export { RevisionForks, type RevisionOptions, type RevisionRequest, type RevisionSource };
