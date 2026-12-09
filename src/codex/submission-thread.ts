import {
  ashtrayDeveloperInstructions, ashtrayImplementationInstructions, ashtrayManagedImplementationInstructions, ashtrayObservationInstructions,
  discussionInstructions, forkDiscussion,
} from "./ashtray";
import { instructionMode, projectTurnInstructions } from "./project-instructions";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { Context } from "./submission-context";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FreshChat } from "./service-types";
import type { ModelSpeed } from "#src/shared/rpc";
import type { Options } from "./turn-options";
import { hasText } from "#src/shared/text";
import { optional } from "./protocol-fields";
import { verifyAssignment } from "./submission-context";

type ThreadOptions = Pick<Options, "conversation" | "history" | "transport">;
interface PreparedThread {
  readonly threadId: string;
  readonly speed: ModelSpeed;
  readonly collaborationMode?: CollaborationMode;
}

const structuredInstructions = ({ attempt, discussion, mode }: DeepReadonly<Pick<Context, "attempt" | "mode"> & Partial<Pick<Context, "discussion">>>): string | undefined => {
  if (discussion) {
    return discussionInstructions(discussion.type);
  }
  if (attempt?.type === "ashtray-observation") {
    return ashtrayObservationInstructions;
  }
  if (mode !== "drafting") {
    return optional();
  }
  return ashtrayDeveloperInstructions;
};

const workflowInstructions = ({
  attempt, mode, ciScope, discussion, discussionContinuation, instructions,
}: DeepReadonly<Context>): string | undefined => {
  if (mode === "implementing") {
    if (ciScope) {
      return ashtrayManagedImplementationInstructions;
    }
    return ashtrayImplementationInstructions;
  }
  if (instructions && (discussionContinuation || discussion?.fork)) {
    return discussionInstructions(discussionContinuation?.record.type ?? discussion?.type);
  }
  if (instructions) {
    return structuredInstructions({ attempt, mode });
  }
  return optional();
};

const collaborationMode = (
  context: DeepReadonly<Context>,
  { chat }: DeepReadonly<FreshChat>,
): CollaborationMode | undefined => {
  const { input, instructions } = context;
  const workflow = workflowInstructions(context);
  const turnInstructions = projectTurnInstructions(instructions, workflow);
  if (hasText(turnInstructions)) {
    return instructionMode(input.model ?? chat.model, input.effort ?? chat.reasoningEffort, turnInstructions);
  }
  return optional();
};

const startThread = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Preparing a thread records live conversation state.
  { conversation, history, transport }: Readonly<ThreadOptions>,
  context: DeepReadonly<Context>,
): Promise<PreparedThread> => {
  const { attempt, discussion, folder, instructions, input: { model, speed } } = context;
  if (discussion?.fork) {
    const fresh = await forkDiscussion(transport, { folder, fork: discussion.fork, instructions, model, speed, type: discussion.type });
    history.projectThreads.remember(fresh.chat.id, instructions);
    conversation.fresh.set(fresh.chat.id, fresh);
    await history.rememberSpeed(fresh.chat.id, fresh.chat.speed ?? "normal");
    return { collaborationMode: collaborationMode(context, fresh), speed: speed ?? fresh.chat.speed ?? "normal", threadId: fresh.chat.id };
  }
  const fresh = await history.startEmpty({
    developerInstructions: structuredInstructions(context),
    folder,
    instructions,
    model,
    speed,
    type: attempt?.type ?? (attempt && "ashtray"),
  });
  return { speed: speed ?? fresh.chat.speed ?? "normal", threadId: fresh.chat.id };
};

const prepareThread = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Preparing a thread records live conversation state.
  options: Readonly<ThreadOptions>,
  context: DeepReadonly<Context>,
): Promise<PreparedThread> => {
  const { input: { threadId }, folder, instructions, cwd, discussionContinuation } = context;
  if (!hasText(threadId)) {
    return startThread(options, context);
  }
  const fresh = options.conversation.fresh.has(threadId);
  const current = await options.history.resumeIdle(threadId, cwd, {
    developerInstructions: structuredInstructions(context),
    discussion: discussionContinuation?.record,
    instructions,
    linked: Boolean(folder),
  });
  await verifyAssignment({ cwd, folder, fresh }, current);
  const speed = context.input.speed ?? current.chat.speed ?? "normal";
  return { collaborationMode: collaborationMode(context, current), speed, threadId };
};

export { prepareThread };
