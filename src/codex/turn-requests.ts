import type { AshtrayChat, PermissionMode } from "#src/shared/rpc";
import { ashtrayApprovalPrompt, finalDraftText } from "./ashtray";
import { nullable, optional } from "./protocol-fields";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Options } from "./turn-options";
import type { Params } from "./service-types";
import type { Thread } from "./generated/v2/Thread";
import { displayMessage } from "./transcript";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";

const LAST = -1;

const implementationPermissions = (ashtray: DeepReadonly<AshtrayChat>, selected: PermissionMode | undefined): PermissionMode => {
  const permissions = selected ?? ashtray.permissions;
  if (permissions !== "ask" && permissions !== "full-access") {
    throw new Error("Choose Ask for Approval or Full Access to implement this draft.");
  }
  return permissions;
};

type TurnInput = Params<"send">;
type ApprovalInput = Params<"approveAshtrayDraft">;
interface Request {
  readonly input: TurnInput;
  readonly ashtray?: DeepReadonly<AshtrayChat>;
  readonly ciScope?: ApprovalInput["ciScope"];
}

type ApprovedDraft = DeepReadonly<AshtrayChat & { clientId: string; draft: NonNullable<AshtrayChat["draft"]> }>;
const approvedDraft = (ashtray: DeepReadonly<AshtrayChat> | null | undefined, draftName: string): ApprovedDraft => {
  if (!ashtray?.draft || !hasText(ashtray.clientId)) {
    throw new Error("This chat has no saved Ashtray draft to approve.");
  }
  if (ashtray.draft.name !== draftName) {
    throw new Error("The draft changed. Review the current draft before approving.");
  }
  return { ...ashtray, clientId: ashtray.clientId, draft: ashtray.draft };
};

const verifySavedChat = ({ type, projectId }: TurnInput, drafting: boolean): void => {
  if (type && drafting !== (type === "ashtray")) {
    throw new Error("A saved chat keeps its chat type.");
  }
  if (isDefined(projectId)) {
    throw new Error("Choose a project folder when starting a new chat.");
  }
};

class TurnRequests {
  private readonly options: Options;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service owns live session state.
  public constructor(options: Options) {
    this.options = options;
  }

  private async sendSettings(input: TurnInput): Promise<{ drafting: boolean; projectId?: string }> {
    const { projectId, threadId, type } = input;
    if (!hasText(threadId)) {
      return { drafting: type === "ashtray", projectId };
    }
    const previous = await this.options.settings.ashtray?.read(threadId);
    const drafting = Boolean(previous);
    verifySavedChat(input, drafting);
    await this.checkDraftCanContinue(threadId, previous);
    return { drafting, projectId: await this.savedProject(threadId) };
  }

  private async savedProject(threadId: string): Promise<string | undefined> {
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh) {
      return optional(fresh.chat.projectId);
    }
    const { thread } = await this.options.transport.request("thread/read", { threadId });
    return optional(thread.projectId);
  }

  public async message(input: TurnInput): Promise<Request> {
    if (this.options.conversation.snapshot.account !== "signedIn") {
      throw new Error("Sign in before sending a message.");
    }
    if (!input.text.trim()) {
      throw new Error("Enter a message.");
    }
    const { drafting, projectId } = await this.sendSettings(input);
    if (drafting && !this.options.settings.ashtray) {
      throw new Error("Ashtray drafting is unavailable.");
    }
    return { input: { ...input, projectId }, ...(drafting && { ashtray: { draft: nullable() } }) };
  }

  private async approvalSource(threadId: string, clientId: string): Promise<{ original: string; thread: Thread }> {
    const [{ thread }, turn] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.options.history.completedDraftTurn(threadId, clientId),
    ]);
    const request = turn?.items.find((item) => item.type === "userMessage" && item.clientId === clientId);
    const original = request && displayMessage(request)?.text;
    if (!hasText(original?.trim())) {
      throw new Error("Could not find the original Ashtray request.");
    }
    return { original, thread };
  }

  public async approval({ threadId, draftName, permissions, comments, ciScope }: ApprovalInput): Promise<Request> {
    if (this.options.conversation.snapshot.account !== "signedIn") {
      throw new Error("Sign in before approving the draft.");
    }
    const ashtray = approvedDraft(await this.options.settings.ashtray?.read(threadId), draftName);
    const selectedPermissions = implementationPermissions(ashtray, permissions);
    await this.checkPreviousImplementation(threadId, ashtray);
    const { original, thread } = await this.approvalSource(threadId, ashtray.clientId);
    if (ciScope && (!hasText(thread.projectId) || !this.options.settings.managedCi)) {
      throw new Error("Select a project folder with a Telete workflow.");
    }
    return {
      ashtray,
      ciScope,
      input: {
        effort: optional(thread.reasoningEffort),
        model: optional(thread.model),
        permissions: selectedPermissions,
        projectId: optional(thread.projectId),
        text: ashtrayApprovalPrompt(original, ashtray.draft, { comments, managedCi: Boolean(ciScope) }),
        threadId,
      },
    };
  }

  private async recoverDraft(
    threadId: string,
    stored: DeepReadonly<AshtrayChat | null | undefined>,
  ): Promise<AshtrayChat | null | undefined> {
    if (hasText(stored?.clientId) && !stored.draft && !hasText(stored.error) && !this.options.conversation.fresh.has(threadId)) {
      const turn = await this.options.history.completedDraftTurn(threadId, stored.clientId);
      if (turn) {
        const completed = await this.options.completeDraft(threadId, stored, finalDraftText(turn.items));
        this.options.conversation.historyChanged(threadId);
        return completed;
      }
    }
    return stored;
  }

  private async checkDraftCanContinue(threadId: string, stored: DeepReadonly<AshtrayChat> | null | undefined): Promise<void> {
    const previous = await this.recoverDraft(threadId, stored);
    if (previous?.draft) {
      throw new Error("This chat already has a saved Ashtray draft.");
    }
    if (previous?.canRetrySave === true) {
      throw new Error("Retry saving this chat’s Ashtray draft.");
    }
    if (this.options.draftSaves.has(threadId)) {
      throw new Error("Wait for the Ashtray draft to save.");
    }
  }

  private async checkPreviousImplementation(threadId: string, ashtray: DeepReadonly<AshtrayChat>): Promise<void> {
    const latest = ashtray.implementationClientIds?.at(LAST);
    if (!hasText(latest)) {
      return;
    }
    const previous = await this.options.history.findClientTurn(threadId, latest);
    // Older versions could complete an implementation turn with Read-only access.
    if (previous?.status === "completed" && (ashtray.permissions === "ask" || ashtray.permissions === "full-access")) {
      throw new Error("This draft already has a completed implementation run.");
    }
    if (previous?.status === "inProgress") {
      throw new Error("This Ashtray draft is already being implemented.");
    }
  }
}

export { type Request, TurnRequests };
