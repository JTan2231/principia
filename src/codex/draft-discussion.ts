/* oxlint-disable import/max-dependencies -- Discussion forks need the project, thread, and existing Ashtray contracts. */
import type { AshtrayDraft, AshtrayObservation } from "#src/shared/ashtray";
import type { ChatType, DraftDiscussion, ModelSpeed, ProjectFolder } from "#src/shared/rpc";
import type { FreshChat, ProjectInstructions } from "./service-types";
import { JSON_INDENT, draftFields } from "./ashtray-schema";
import { PREVIEW_LENGTH, summarize } from "./transcript";
import { checkProjectPath, verifyProjectCwd } from "./projects";
import { nullable, optional } from "./protocol-fields";
import { speedFromTier, tierFromSpeed } from "#src/shared/model-speed";
import type { CodexTransport } from "./transport";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DiscussionQuestion } from "./transcript";
import { hasText } from "#src/shared/text";
import { projectThreadOverrides } from "./project-thread";

const discussionThreadSource = "principia-ashtray-discussion";
const ashtrayRecordLabel = (type?: ChatType): string => {
  if (type === "ashtray-observation") {
    return "observation";
  }
  return "draft";
};

const discussionInstructions = (type?: DraftDiscussion["type"]): string => {
  if (type === "ashtray-observation") {
    return "Answer questions about the saved Ashtray observation in plain language. Use the supplied observation as the record to discuss and the earlier conversation as background. Describe the recorded connections and discuss the user's questions.";
  }
  return "Answer questions about the saved Ashtray draft in plain language. Treat the earlier conversation and supplied context as background. Use the supplied draft as the version to discuss.";
};

type DiscussedRecord =
  | { readonly type?: never; readonly draft: AshtrayDraft }
  | { readonly type: "ashtray-observation"; readonly observation: AshtrayObservation };

interface DiscussionRecord extends DraftDiscussion, DiscussionQuestion {
  readonly sourceThreadId: string;
  readonly posted: boolean;
  readonly forked?: boolean;
  readonly firstTurnId?: string;
}

interface DraftDiscussionStorage {
  readonly close: () => Promise<void>;
  readonly list: (sourceThreadId: string) => Promise<readonly DiscussionRecord[]>;
  readonly markPosted: (threadId: string, turnId: string) => Promise<void>;
  readonly read: (threadId: string) => Promise<DiscussionRecord | undefined>;
  readonly remove: (threadId: string) => Promise<void>;
  readonly write: (record: DiscussionRecord) => Promise<void>;
}

interface DiscussionContinuation {
  readonly cwd: string;
  readonly record: DiscussionRecord;
}

interface DiscussionFork {
  readonly clientId: string;
  readonly threadId: string;
  readonly turnId: string;
  readonly cwd: string;
}

interface DiscussionSeed {
  readonly sourceThreadId: string;
  readonly draftName: string;
  readonly text: string;
  readonly fork?: DiscussionFork;
  readonly type?: DraftDiscussion["type"];
}

const discussionPreview = ({ question, type }: Readonly<Pick<DiscussionQuestion, "question"> & Pick<DraftDiscussion, "type">>): string => {
  let fallback = "Draft discussion";
  if (type === "ashtray-observation") {
    fallback = "Observation discussion";
  }
  return (question.trim() || fallback).slice(0, PREVIEW_LENGTH).toWellFormed();
};

const discussionSeed = (
  sourceThreadId: string,
  record: DeepReadonly<DiscussedRecord>,
  { fork, original }: Readonly<{ fork?: DiscussionFork; original?: string }>,
): DiscussionSeed => {
  const parts = [];
  if (hasText(original)) {
    parts.push("## Original request", original);
  }
  if (record.type === "ashtray-observation") {
    parts.push("## Saved Ashtray observation", JSON.stringify(record.observation, optional(), JSON_INDENT));
    return { draftName: record.observation.name, fork, sourceThreadId, text: parts.join("\n\n"), type: record.type };
  }
  parts.push("## Saved Ashtray draft", JSON.stringify(record.draft, draftFields, JSON_INDENT));
  return { draftName: record.draft.name, fork, sourceThreadId, text: parts.join("\n\n") };
};

const forkDiscussion = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  { folder, fork, instructions, model, speed, type }: DeepReadonly<{
    folder?: ProjectFolder; fork: DiscussionFork; instructions: ProjectInstructions | null; model?: string; speed?: ModelSpeed; type?: DraftDiscussion["type"];
  }>,
): Promise<FreshChat> => {
  await checkProjectPath(fork.cwd);
  if (folder) {
    verifyProjectCwd(fork.cwd, folder);
  }
  const { approvalPolicy, cwd, model: effectiveModel, reasoningEffort, sandbox, serviceTier, thread } = await transport.request("thread/fork", {
    approvalPolicy: "never",
    cwd: fork.cwd,
    ...projectThreadOverrides({ instructions, projectId: folder?.id }, discussionInstructions(type)),
    ephemeral: false,
    excludeTurns: true,
    lastTurnId: fork.turnId,
    ...(speed && { serviceTier: tierFromSpeed(speed) }),
    model,
    sandbox: "read-only",
    threadId: fork.threadId,
    threadSource: discussionThreadSource,
  });
  if (thread.id === fork.threadId || thread.forkedFromId !== fork.threadId || thread.threadSource !== discussionThreadSource ||
    thread.ephemeral || cwd !== fork.cwd || thread.projectId !== nullable(folder?.id) || approvalPolicy !== "never" ||
    sandbox.type !== "readOnly" || sandbox.networkAccess) {
    if (thread.id && thread.id !== fork.threadId) {
      await Promise.allSettled([transport.request("thread/delete", { threadId: thread.id })]);
    }
    throw new Error(`Codex could not start a read-only discussion in the ${ashtrayRecordLabel(type)}’s working directory.`);
  }
  return { chat: { ...summarize(thread), model: effectiveModel, reasoningEffort, speed: speedFromTier(serviceTier) }, cwd };
};

export {
  type DiscussedRecord,
  type DiscussionContinuation,
  type DiscussionFork,
  type DiscussionRecord,
  type DiscussionSeed,
  type DraftDiscussionStorage,
  ashtrayRecordLabel,
  discussionInstructions,
  discussionPreview,
  discussionSeed,
  discussionThreadSource,
  forkDiscussion,
};
