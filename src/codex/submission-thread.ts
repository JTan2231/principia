import type { ChatStartingSettings, ModelOption, ModelSpeed } from "#src/shared/rpc";
import {
  ashtrayImplementationInstructions, ashtrayManagedImplementationInstructions,
  discussionInstructions, forkDiscussion,
} from "./ashtray";
import { instructionMode, projectTurnInstructions } from "./project-instructions";
import { nullable, optional } from "./protocol-fields";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { Context } from "./submission-context";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FreshChat } from "./service-types";
import type { Options } from "./turn-options";
import { hasText } from "#src/shared/text";
import { verifyAssignment } from "./submission-context";

type ThreadOptions = Pick<Options, "conversation" | "history" | "listModels" | "transport">;
interface PreparedThread {
  readonly threadId: string;
  readonly speed: ModelSpeed;
  readonly startingSettings?: ChatStartingSettings;
  readonly collaborationMode?: CollaborationMode;
}

const structuredInstructions = ({ discussion, draftingInstructions }: DeepReadonly<Context>): string | undefined => {
  if (discussion) {
    return discussionInstructions(discussion.type);
  }
  return draftingInstructions;
};

const workflowInstructions = ({
  draftingInstructions, mode, ciScope, discussion, discussionContinuation, instructions,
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
  return draftingInstructions;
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

const defaultEffort = async (listModels: ThreadOptions["listModels"], model: string): Promise<string | undefined> => {
  const catalog = await listModels().catch(() => []);
  return catalog.find((entry: DeepReadonly<ModelOption>) => entry.model === model)?.defaultReasoningEffort;
};

const preparedSettings = async (
  { chat }: DeepReadonly<FreshChat>,
  { input }: DeepReadonly<Context>,
  { history: { awaitingFirstTurn }, listModels }: DeepReadonly<Pick<ThreadOptions, "history" | "listModels">>,
): Promise<PreparedThread> => {
  const speed = input.speed ?? chat.speed ?? "normal";
  const prepared = { speed, threadId: chat.id };
  let { model } = chat;
  if (hasText(input.threadId)) { model = input.model ?? model; }
  if (!awaitingFirstTurn.has(chat.id) || !hasText(model)) { return prepared; }
  const effort = input.effort ?? chat.reasoningEffort ?? await defaultEffort(listModels, model);
  return { ...prepared, startingSettings: { effort: nullable(effort), model, speed } };
};

// The Ashtray store is outside the project. Grant writes only to ordinary
// Full Access chats. Structured turns save through the desktop after validation.
const ashtrayWrite = (context: DeepReadonly<Context>): boolean =>
  context.permissions === "full-access" && context.mode === "chat" && !context.discussion && !context.discussionContinuation;

const startThread = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Preparing a thread records live conversation state.
  { conversation, history, transport }: Readonly<ThreadOptions>,
  context: DeepReadonly<Context>,
): Promise<FreshChat> => {
  const { attempt, discussion, folder, instructions, input: { model, speed } } = context;
  if (discussion?.fork) {
    const fresh = await forkDiscussion(transport, { folder, fork: discussion.fork, instructions, model, speed, type: discussion.type });
    history.projectThreads.remember(fresh.chat.id, { instructions, projectId: folder?.id });
    conversation.fresh.set(fresh.chat.id, fresh);
    await history.rememberSpeed(fresh.chat.id, fresh.chat.speed ?? "normal");
    return fresh;
  }
  return history.startEmpty({
    ashtrayWrite: ashtrayWrite(context),
    developerInstructions: structuredInstructions(context),
    folder,
    instructions,
    model,
    speed,
    type: attempt?.type ?? (attempt && "ashtray"),
  });
};

const resumeThread = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Preparing a thread records live conversation state.
  options: Readonly<ThreadOptions>,
  context: DeepReadonly<Context>,
  threadId: string,
): Promise<FreshChat> => {
  const { folder, instructions, cwd, discussionContinuation } = context;
  const fresh = options.conversation.fresh.has(threadId);
  const current = await options.history.resumeIdle(threadId, cwd, {
    ashtrayWrite: ashtrayWrite(context),
    developerInstructions: structuredInstructions(context),
    discussion: discussionContinuation?.record,
    instructions,
    projectId: folder?.id,
  });
  await verifyAssignment({ cwd, folder, fresh }, current);
  return current;
};

const prepareThread = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Preparing a thread records live conversation state.
  options: Readonly<ThreadOptions>,
  context: DeepReadonly<Context>,
): Promise<PreparedThread> => {
  const { threadId } = context.input;
  if (hasText(threadId)) {
    const current = await resumeThread(options, context, threadId);
    return {
      ...await preparedSettings(current, context, options),
      collaborationMode: collaborationMode(context, current),
    };
  }
  const created = await startThread(options, context);
  if (!context.attempt && !context.discussion) {
    options.history.awaitingFirstTurn.add(created.chat.id);
  }
  return {
    ...await preparedSettings(created, context, options),
    ...(context.discussion?.fork && { collaborationMode: collaborationMode(context, created) }),
  };
};

export { prepareThread };
