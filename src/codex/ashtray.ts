import type { AshtrayConnectionComment, AshtrayDraft } from "#src/shared/ashtray";
import { AshtrayOutputError, JSON_INDENT, draftFields } from "./ashtray-schema";
import { nullable, optional } from "./protocol-fields";
import { saveAshtrayDraft, saveAshtrayObservation } from "./ashtray-storage";
import type { AshtrayChat } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";

const LAST_ITEM = -1;
type AgentMessage = Extract<ThreadItem, { type: "agentMessage" }>;
interface AshtrayStorage {
  readonly read: (threadId: string) => Promise<AshtrayChat | null>;
  readonly replace: (threadId: string, expected: DeepReadonly<AshtrayChat | null>, value: DeepReadonly<AshtrayChat>) => Promise<boolean>;
  readonly close: () => Promise<void>;
  readonly remove?: (threadId: string) => Promise<void>;
  readonly store: (projectId: string | null) => string;
}

interface DraftSaveOptions {
  readonly turnId: string;
  readonly output?: string;
  readonly retry?: boolean;
}

const originalRequestHeading = "## Original request";
const approvedDraftHeading = "## Approved Ashtray draft";
const ashtrayDraftInstructions = `When drafting with the Ashtray proposal schema, put the complete proposal for the user's request in the final response.
Choose a short, descriptive draft name. Use one or more layers to group related changes.
Each change must use systems and a layer declared in the draft. Repeat the system for a change within one system.
Give each change a concrete, single-line objective. Put relevant file paths or interface locations on separate lines in references.
Use an empty string if there are no references.
When the user approves the saved Ashtray draft for implementation, implement it with the available access and report progress and results in plain language.`;

const ashtrayObservationInstructions = `Put the complete observation in the final response using the Ashtray observation schema.
Choose a short, descriptive name. Use one or more layers to group related connections.
Use only declared systems and layers. Repeat the system for a connection within one system.
Give each connection a concrete, single-line description of the current state.
Read the available context to make the observation. Keep the project unchanged.`;

const withGuidelines = (instructions: string, introduction: string, guidelines?: string | null): string => {
  if (!hasText(guidelines?.trim())) {
    return instructions;
  }
  return [instructions, "These Ashtray guidelines apply only to this turn.", introduction, guidelines].join("\n\n");
};

const ashtrayDeveloperInstructions = (guidelines?: string | null, type?: AshtrayChat["type"]): string => {
  if (type === "ashtray-observation") {
    return withGuidelines(
      ashtrayObservationInstructions,
      "Apply these user guidelines where they help document current connections within the observation schema.",
      guidelines,
    );
  }
  return withGuidelines(
    ashtrayDraftInstructions,
    "Follow these user guidelines when drafting within the schema requirements.",
    guidelines,
  );
};

const ashtrayImplementationInstructions =
  "The drafting instructions apply to the earlier proposal. Implement the approved Ashtray draft with the available access and report progress and results in plain language.";

const ashtrayManagedImplementationInstructions =
  "Implement the approved Ashtray draft in the development worktree set as this turn's working directory. " +
  "Use this worktree for all edits. Commit the changes and leave the worktree clean and in place. " +
  "Report the commit or any blocker in plain language, then end the turn. " +
  "Principia submits the selected CI workflow after the turn and handles deployment and worktree cleanup.";

const finalDraftText = (items: Readonly<Iterable<ThreadItem>>): string | undefined => {
  const messages: { latest?: AgentMessage; final?: AgentMessage } = {};
  for (const item of items) {
    if (item.type === "agentMessage") {
      messages.latest = item;
      if (item.phase === "final_answer") {
        messages.final = item;
      }
    }
  }
  const { final, latest } = messages;
  // Older providers can omit the phase on the last assistant item.
  if (final || (latest?.phase !== null && isDefined(latest?.phase))) {
    return final?.text;
  }
  return latest?.text;
};

interface ApprovalOptions {
  readonly comments?: string;
  readonly connectionComments?: readonly AshtrayConnectionComment[];
  readonly managedCi?: boolean;
}

const ashtrayApprovalPrompt = (
  original: string,
  draft: DeepReadonly<AshtrayDraft>,
  { comments, connectionComments, managedCi }: DeepReadonly<ApprovalOptions> = {},
): string => {
  let instructions = "Implement the approved Ashtray draft.";
  if (managedCi === true) {
    instructions = ashtrayManagedImplementationInstructions;
  }
  const prompt = [
    instructions,
    originalRequestHeading,
    original,
    approvedDraftHeading,
    JSON.stringify(draft, draftFields, JSON_INDENT),
  ];
  if (connectionComments && connectionComments.length > 0) {
    prompt.push(
      "## Connection comments",
      "Use the approved draft as the baseline. Apply each comment during implementation to the change whose id matches its connectionId.",
      JSON.stringify(connectionComments, optional(), JSON_INDENT),
    );
  }
  if (hasText(comments?.trim())) {
    prompt.push("## Approval comments", comments);
  }
  return prompt.join("\n\n");
};

const approvalPromptMatchesDraft = (text: string, original: string, draftName: string): boolean => {
  const separator = "\n\n";
  const start = text.indexOf(separator);
  const section = [
    "",
    originalRequestHeading,
    original,
    approvedDraftHeading,
    `{\n  "name": ${JSON.stringify(draftName)},`,
  ];
  return start !== LAST_ITEM && text.startsWith(section.join(separator), start);
};

const saveError = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return "Codex could not complete the operation.";
};
const publishResult = async (
  storage: AshtrayStorage,
  threadId: string,
  { expected, result }: DeepReadonly<{ expected: AshtrayChat; result: AshtrayChat }>,
): Promise<AshtrayChat> => {
  if (await storage.replace(threadId, expected, result)) {
    return result;
  }
  return await storage.read(threadId) ?? { draft: nullable(), error: "Could not find the Ashtray source chat." };
};

const storeOutput = async (
  store: string,
  threadId: string,
  { output, result, turnId }: DeepReadonly<{ result: AshtrayChat } & DraftSaveOptions>,
): Promise<AshtrayChat> => {
  if (!hasText(output?.trim())) {
    throw new AshtrayOutputError("Codex did not return an Ashtray record.");
  }
  const completed: AshtrayChat = { ...result, draftSource: { threadId, turnId } };
  if (result.type === "ashtray-observation") {
    completed.observation = await saveAshtrayObservation(store, threadId, output);
  } else {
    completed.draft = await saveAshtrayDraft(store, threadId, output);
  }
  return completed;
};
const canSave = (current: DeepReadonly<AshtrayChat>, attempt: DeepReadonly<AshtrayChat>, retry?: boolean): boolean =>
  current.clientId === attempt.clientId &&
  current.type === attempt.type &&
  current.projectId === attempt.projectId &&
  !current.draft && !current.observation &&
  (!hasText(current.error) || retry === true);

const completeAshtrayDraft = async (
  storage: AshtrayStorage,
  threadId: string,
  { attempt, output, readProject, retry, turnId }: DeepReadonly<{
    attempt: AshtrayChat; readProject: (threadId: string) => Promise<string | null>;
  } & DraftSaveOptions>,
): Promise<AshtrayChat> => {
  const result = {
    ...(attempt.type && { type: attempt.type }),
    ...(!attempt.type && { approvedDraftName: nullable() }),
    clientId: attempt.clientId,
    draft: nullable(),
    originalDraftPermissions: attempt.originalDraftPermissions,
    permissions: attempt.permissions,
    projectId: attempt.projectId,
  };
  try {
    const current = await storage.read(threadId);
    if (!current || !canSave(current, attempt, retry)) {
      return current ?? { ...result, error: "Could not find the Ashtray source chat." };
    }
    // Only attempts saved before project storage need a thread lookup.
    if (!isDefined(result.projectId)) { result.projectId = await readProject(threadId); }
    return await publishResult(storage, threadId, {
      expected: attempt,
      result: await storeOutput(storage.store(result.projectId), threadId, { output, result, turnId }),
    });
  } catch (error) {
    const failed = {
      ...result,
      canRetrySave: !(error instanceof AshtrayOutputError),
      error: saveError(error),
    };
    // A concurrent save can finish before the store reports an error.
    return publishResult(storage, threadId, { expected: attempt, result: failed }).catch(() => failed);
  }
};

export { type AttachmentInput, type OriginalRequest, checkAttachmentLimits, checkedConnectionComments, originalRequest, verifyVideos } from "./ashtray-input";
export { type DiscussionContinuation, type DiscussionRecord, type DiscussionSeed, ashtrayRecordLabel, discussionInstructions, discussionPreview, discussionSeed, forkDiscussion } from "./draft-discussion";
export { type DiscussionSource, discussionSource } from "./discussion-source";
export { readDraftTabStatus } from "./draft-tab-status";
export { AshtrayOutputError, ashtrayOutputSchema } from "./ashtray-schema";
export { ashtrayObservationOutputSchema } from "./observation-schema";
export { saveAshtrayDraft } from "./ashtray-storage";
export {
  type AgentMessage,
  type AshtrayStorage,
  type DraftSaveOptions,
  approvalPromptMatchesDraft,
  ashtrayApprovalPrompt,
  ashtrayDeveloperInstructions,
  ashtrayImplementationInstructions,
  ashtrayManagedImplementationInstructions,
  completeAshtrayDraft,
  finalDraftText,
};
