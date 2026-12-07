import {
  ashtrayDeveloperInstructions, ashtrayImplementationInstructions, ashtrayManagedImplementationInstructions, discussionInstructions, forkDiscussion,
} from "./ashtray";
import { instructionMode, projectTurnInstructions } from "./project-instructions";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { Context } from "./submission-context";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FreshChat } from "./service-types";
import type { Options } from "./turn-options";
import { hasText } from "#src/shared/text";
import { optional } from "./protocol-fields";
import { verifyAssignment } from "./submission-context";

type ThreadOptions = Pick<Options, "conversation" | "history" | "transport">;
interface PreparedThread {
  readonly threadId: string;
  readonly collaborationMode?: CollaborationMode;
}

const workflowInstructions = ({
  mode, ciScope, discussion, discussionContinuation, instructions,
}: DeepReadonly<Context>): string | undefined => {
  if (mode === "implementing") {
    if (ciScope) {
      return ashtrayManagedImplementationInstructions;
    }
    return ashtrayImplementationInstructions;
  }
  if (instructions && mode === "drafting") {
    return ashtrayDeveloperInstructions;
  }
  if (instructions && (discussionContinuation || discussion?.fork)) {
    return discussionInstructions;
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
  const { discussion, folder, instructions, mode, input: { model } } = context;
  if (discussion?.fork) {
    const fresh = await forkDiscussion(transport, { folder, fork: discussion.fork, instructions, model });
    history.projectThreads.remember(fresh.chat.id, instructions);
    conversation.fresh.set(fresh.chat.id, fresh);
    return { collaborationMode: collaborationMode(context, fresh), threadId: fresh.chat.id };
  }
  return {
    threadId: await history.startEmpty({
      ashtray: mode === "drafting",
      developerInstructions: discussion && discussionInstructions,
      folder,
      instructions,
      model,
    }),
  };
};

const prepareThread = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Preparing a thread records live conversation state.
  options: Readonly<ThreadOptions>,
  context: DeepReadonly<Context>,
): Promise<PreparedThread> => {
  const { input: { threadId }, folder, instructions, cwd, mode, discussionContinuation } = context;
  if (!hasText(threadId)) {
    return startThread(options, context);
  }
  const fresh = options.conversation.fresh.has(threadId);
  const current = await options.history.resumeIdle(threadId, cwd, {
    discussion: discussionContinuation?.record,
    drafting: mode === "drafting",
    instructions,
    linked: Boolean(folder),
  });
  await verifyAssignment({ cwd, folder, fresh }, current);
  return { collaborationMode: collaborationMode(context, current), threadId };
};

export { prepareThread };
