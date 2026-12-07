import type { AshtrayChat, ModelOption, PermissionMode } from "#src/shared/rpc";
import type { DiscussionSeed, ImageInput, OriginalRequest } from "./ashtray";
import { ashtrayApprovalPrompt, checkImageLimits, discussionSeed, finalDraftText, originalRequest } from "./ashtray";
import { nullable, optional } from "./protocol-fields";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Options } from "./turn-options";
import type { Params } from "./service-types";
import type { Thread } from "./generated/v2/Thread";
import { chatThread } from "./chat-list";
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
  readonly imageInputs?: readonly ImageInput[];
  readonly ashtray?: DeepReadonly<AshtrayChat>;
  readonly discussion?: DiscussionSeed;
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

  private async sendSettings(input: TurnInput): Promise<{ drafting: boolean; projectId?: string; model?: string }> {
    const { projectId, threadId, type } = input;
    if (!hasText(threadId)) {
      return { drafting: type === "ashtray", model: input.model, projectId };
    }
    const previous = await this.options.settings.ashtray?.read(threadId);
    const drafting = Boolean(previous);
    verifySavedChat(input, drafting);
    await this.checkDraftCanContinue(threadId, previous);
    const saved = await this.savedSettings(threadId);
    return { drafting, model: optional(input.model ?? saved.model), projectId: optional(saved.projectId) };
  }

  private async savedSettings(threadId: string): Promise<Readonly<{ model: string | null; projectId?: string | null }>> {
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh) {
      return fresh.chat;
    }
    const { thread } = await this.options.transport.request("thread/read", { threadId });
    return chatThread(thread);
  }

  private async imageModel(model?: string, useFallback = false): Promise<string> {
    const catalog = await this.options.listModels();
    const selected = catalog.find((entry: DeepReadonly<ModelOption>) => {
      if (hasText(model)) {
        return entry.model === model;
      }
      return entry.isDefault;
    });
    if (selected?.inputModalities.includes("image") === true) {
      return selected.model;
    }
    if (useFallback) {
      const fallback = catalog.find((entry: DeepReadonly<ModelOption>) => entry.inputModalities.includes("image"));
      if (fallback) {
        return fallback.model;
      }
    }
    throw new Error("Choose a model that accepts images before sending this message.");
  }

  private async imageInputs(images: TurnInput["images"], model?: string): Promise<Request["imageInputs"]> {
    if (!images || images.length === 0) {
      return optional();
    }
    await this.imageModel(model);
    return this.options.settings.images.inputs(images);
  }

  public async message(input: TurnInput): Promise<Request> {
    if (this.options.conversation.snapshot.account !== "signedIn") {
      throw new Error("Sign in before sending a message.");
    }
    if (!input.text.trim() && (input.images?.length ?? 0) === 0) {
      throw new Error("Enter a message or attach an image.");
    }
    if (input.draftDiscussion) {
      return this.discussion(input, input.draftDiscussion.threadId);
    }
    return this.regularMessage(input);
  }

  private async regularMessage(input: TurnInput): Promise<Request> {
    const { drafting, projectId, model } = await this.sendSettings(input);
    if (drafting && !this.options.settings.ashtray) {
      throw new Error("Ashtray drafting is unavailable.");
    }
    const imageInputs = await this.imageInputs(input.images, model);
    const permissions = await this.messagePermissions(input);
    return { imageInputs, input: { ...input, permissions, projectId }, ...(drafting && { ashtray: { draft: nullable() } }) };
  }

  private async messagePermissions({ permissions, threadId }: TurnInput): Promise<PermissionMode | undefined> {
    if (!hasText(threadId)) {
      return permissions;
    }
    const discussion = await this.options.settings.draftDiscussions?.read(threadId);
    if (!discussion) {
      return permissions;
    }
    if (!await this.options.history.discussionPosted(discussion)) {
      throw new Error("The first question was not delivered. Start a discussion from the saved draft.");
    }
    return "read-only";
  }

  private async discussion(input: TurnInput, threadId: string): Promise<Request> {
    const { clientId, draft } = await this.discussionDraft(threadId);
    const { original, imageInputs: originalImages, thread } = await this.draftSource(threadId, clientId);
    const { imageInputs, model } = await this.discussionImages(input, originalImages, optional(thread.model));
    let { effort } = input;
    if (!hasText(effort) && model === thread.model) {
      effort = optional(thread.reasoningEffort);
    }
    return {
      discussion: discussionSeed(threadId, original, draft),
      imageInputs,
      input: {
        ...input,
        effort,
        model,
        permissions: "read-only",
        projectId: optional(thread.projectId),
      },
    };
  }

  private async discussionDraft(threadId: string): Promise<ApprovedDraft> {
    if (!this.options.settings.draftDiscussions) {
      throw new Error("Draft discussions are unavailable.");
    }
    const ashtray = await this.options.settings.ashtray?.read(threadId);
    if (!ashtray?.draft || !hasText(ashtray.clientId)) {
      throw new Error("Open a saved Ashtray draft before starting a discussion.");
    }
    return { ...ashtray, clientId: ashtray.clientId, draft: ashtray.draft };
  }

  private async discussionImages(
    input: TurnInput,
    originalImages: readonly Readonly<ImageInput>[],
    sourceModel?: string,
  ): Promise<{ imageInputs: readonly ImageInput[]; model?: string }> {
    const images = input.images ?? [];
    let model = input.model ?? sourceModel;
    if (images.length > 0 || originalImages.length > 0) {
      model = await this.imageModel(model, !hasText(input.model));
    }
    const imageInputs = [...await this.options.settings.images.inputs(images), ...originalImages];
    checkImageLimits(imageInputs, "Reduce the new attachments. The discussion includes images from the original request.");
    return { imageInputs, model };
  }

  private async draftSource(threadId: string, clientId: string): Promise<OriginalRequest & { thread: Thread }> {
    const [{ thread }, turn] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.options.history.completedDraftTurn(threadId, clientId),
    ]);
    return { ...originalRequest(turn, clientId, thread.cwd), thread };
  }

  public async approval({ threadId, draftName, permissions, comments, ciScope }: ApprovalInput): Promise<Request> {
    if (this.options.conversation.snapshot.account !== "signedIn") {
      throw new Error("Sign in before approving the draft.");
    }
    const ashtray = approvedDraft(await this.options.settings.ashtray?.read(threadId), draftName);
    const selectedPermissions = implementationPermissions(ashtray, permissions);
    await this.checkPreviousImplementation(threadId, ashtray);
    const { original, imageInputs, thread } = await this.draftSource(threadId, ashtray.clientId);
    if (ciScope && (!hasText(thread.projectId) || !this.options.settings.managedCi)) {
      throw new Error("Select a project folder with a Telete workflow.");
    }
    return {
      ashtray,
      ciScope,
      imageInputs,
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
