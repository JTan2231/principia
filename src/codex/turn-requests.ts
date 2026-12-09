import type { AshtrayChat, ChatType, ModelOption, ModelSpeed, PermissionMode } from "#src/shared/rpc";
import type { DiscussionContinuation, DiscussionRecord, DiscussionSeed, DiscussionSource, ImageInput, OriginalRequest } from "./ashtray";
import { ashtrayApprovalPrompt, ashtrayRecordLabel, checkImageLimits, discussionSeed, discussionSource, finalDraftText, originalRequest } from "./ashtray";
import { imageModel, supportedSpeed } from "./turn-model";
import { nullable, optional } from "./protocol-fields";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Options } from "./turn-options";
import type { Params } from "./service-types";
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
  readonly discussionContinuation?: DiscussionContinuation;
  readonly ciScope?: ApprovalInput["ciScope"];
}

type ApprovedDraft = DeepReadonly<AshtrayChat & { clientId: string; draft: NonNullable<AshtrayChat["draft"]> }>;
interface MessageSettings {
  readonly type: ChatType;
  readonly model?: string;
  readonly speed?: ModelSpeed;
  readonly projectId?: string;
  readonly discussionContinuation?: DiscussionContinuation;
}

const approvedDraft = (ashtray: DeepReadonly<AshtrayChat> | null | undefined, draftName: string): ApprovedDraft => {
  if (ashtray?.type === "ashtray-observation" || !ashtray?.draft || !hasText(ashtray.clientId)) {
    throw new Error("This chat has no saved Ashtray draft to approve.");
  }
  if (ashtray.draft.name !== draftName) {
    throw new Error("The draft changed. Review the current draft before approving.");
  }
  return { ...ashtray, clientId: ashtray.clientId, draft: ashtray.draft };
};

const verifySavedChat = ({ type, projectId }: TurnInput, savedType: ChatType): void => {
  if (type && type !== savedType) {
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

  private async sendSettings(input: TurnInput): Promise<MessageSettings> {
    const { projectId, threadId, type = "chat" } = input;
    if (!hasText(threadId)) {
      return { model: input.model, projectId, speed: input.speed, type };
    }
    const [previous, discussion] = await Promise.all([
      this.options.settings.ashtray?.read(threadId),
      this.options.settings.draftDiscussions?.read(threadId),
    ]);
    const savedType = previous?.type ?? (previous && "ashtray") ?? "chat";
    verifySavedChat(input, savedType);
    await this.checkDraftCanContinue(threadId, previous);
    const saved = await this.savedSettings(threadId, discussion);
    return {
      discussionContinuation: await this.discussionContinuation(saved.cwd, discussion),
      model: optional(input.model ?? saved.model),
      projectId: optional(saved.projectId),
      speed: await this.savedSpeed(input, threadId, saved.model),
      type: savedType,
    };
  }

  private async savedSpeed(input: TurnInput, threadId: string, currentModel: string | null): Promise<ModelSpeed | undefined> {
    if (!hasText(input.model) || input.model === currentModel) {
      return input.speed;
    }
    return input.speed ?? await this.options.settings.chatSpeeds?.read(threadId) ?? "normal";
  }

  private async discussionContinuation(cwd: string, discussion?: DiscussionRecord): Promise<DiscussionContinuation | undefined> {
    if (!discussion) {
      return optional();
    }
    if (!await this.options.history.discussionPosted(discussion)) {
      throw new Error(`The first question was not delivered. Start a discussion from the saved ${ashtrayRecordLabel(discussion.type)}.`);
    }
    return { cwd, record: discussion };
  }

  private async savedSettings(
    threadId: string,
    discussion?: DiscussionRecord,
  ): Promise<Readonly<{ cwd: string; model: string | null; projectId?: string | null }>> {
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh) {
      return { ...fresh.chat, cwd: fresh.cwd };
    }
    const { thread } = await this.options.transport.request("thread/read", { threadId });
    return chatThread(thread, discussion);
  }

  private async modelInputs(images: TurnInput["images"], { model, speed }: MessageSettings): Promise<Pick<Request, "imageInputs"> & { speed?: ModelSpeed }> {
    let selected = optional<DeepReadonly<ModelOption>>();
    let imageInputs = optional<Request["imageInputs"]>();
    if (images && images.length > 0) {
      selected = await imageModel(this.options.listModels, model);
      imageInputs = await this.options.settings.images.inputs(images);
    }
    return { imageInputs, speed: speed && await supportedSpeed(this.options.listModels, speed, { model, selected }) };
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
    const settings = await this.sendSettings(input);
    const { discussionContinuation, projectId, type } = settings;
    const observation = type === "ashtray-observation";
    const ashtray = type !== "chat";
    this.checkAshtrayAvailable(type, input.threadId, projectId);
    const { imageInputs, speed } = await this.modelInputs(input.images, settings);
    let { permissions } = input;
    if (observation || discussionContinuation) {
      permissions = "read-only";
    }
    return {
      discussionContinuation,
      imageInputs,
      input: { ...input, permissions, projectId, speed },
      ...(ashtray && { ashtray: { draft: nullable(), ...(observation && { type }) } }),
    };
  }

  private checkAshtrayAvailable(type: ChatType, threadId?: string, projectId?: string): void {
    if (type === "chat") {
      return;
    }
    const record = ashtrayRecordLabel(type);
    if (!hasText(threadId) && !hasText(projectId)) {
      throw new Error(`Start an Ashtray ${record} from a project folder.`);
    }
    if (!this.options.settings.ashtray) {
      throw new Error(`Ashtray ${record} creation is unavailable.`);
    }
  }

  private async discussion(input: TurnInput, threadId: string): Promise<Request> {
    const { record, source } = await discussionSource(this.options, threadId);
    const { imageInputs, model, selected } = await this.discussionImages(input, source);
    const speed = input.speed ?? await this.options.settings.chatSpeeds?.read(threadId);
    let { effort } = input;
    if (!hasText(effort) && model === source.thread.model) {
      effort = optional(source.thread.reasoningEffort);
    }
    return {
      discussion: discussionSeed(threadId, record, source),
      imageInputs,
      input: {
        ...input,
        effort,
        model,
        permissions: "read-only",
        projectId: optional(source.thread.projectId),
        speed: await supportedSpeed(this.options.listModels, speed, { model, selected }),
      },
    };
  }

  private async discussionImages(
    input: TurnInput,
    { originalImages, thread, inheritedImages }: DeepReadonly<DiscussionSource>,
  ): Promise<{ imageInputs: readonly ImageInput[]; model?: string; selected?: DeepReadonly<ModelOption> }> {
    const images = input.images ?? [];
    const model = input.model ?? optional(thread.model);
    let selected = optional<DeepReadonly<ModelOption>>();
    if (images.length > 0 || originalImages.length > 0 || inheritedImages === true) {
      selected = await imageModel(this.options.listModels, model, !hasText(input.model));
    }
    const imageInputs = [...await this.options.settings.images.inputs(images), ...originalImages];
    if (originalImages.length > 0) {
      checkImageLimits(imageInputs, "Reduce the new attachments. The discussion includes images from the original request.");
    }
    return { imageInputs, model: selected?.model ?? model, selected };
  }

  private async draftSource(threadId: string, clientId: string): Promise<OriginalRequest & { thread: DiscussionSource["thread"] }> {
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
    if (hasText(stored?.clientId) && !stored.draft && !stored.observation && !hasText(stored.error) &&
      !this.options.conversation.fresh.has(threadId)) {
      const turn = await this.options.history.completedDraftTurn(threadId, stored.clientId);
      if (turn) {
        const completed = await this.options.completeDraft(threadId, stored, { output: finalDraftText(turn.items), turnId: turn.id });
        this.options.conversation.historyChanged(threadId);
        return completed;
      }
    }
    return stored;
  }

  private async checkDraftCanContinue(threadId: string, stored: DeepReadonly<AshtrayChat> | null | undefined): Promise<void> {
    const previous = await this.recoverDraft(threadId, stored);
    const record = ashtrayRecordLabel(previous?.type);
    if (previous?.draft || previous?.observation) {
      throw new Error(`This chat already has a saved Ashtray ${record}.`);
    }
    if (previous?.canRetrySave === true) {
      throw new Error(`Retry saving this chat’s Ashtray ${record}.`);
    }
    if (this.options.draftSaves.has(threadId)) {
      throw new Error(`Wait for the Ashtray ${record} to save.`);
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
