/* oxlint-disable import/max-dependencies -- Discussion forks need the project, thread, and existing Ashtray contracts. */
import type { DraftDiscussion, ProjectFolder } from "#src/shared/rpc";
import type { FreshChat, ProjectInstructions } from "./service-types";
import { JSON_INDENT, draftFields } from "./ashtray-schema";
import { PREVIEW_LENGTH, summarize } from "./transcript";
import { checkProjectPath, verifyProjectCwd } from "./projects";
import type { AshtrayDraft } from "#src/shared/ashtray";
import type { CodexTransport } from "./transport";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DiscussionQuestion } from "./transcript";
import { hasText } from "#src/shared/text";
import { nullable } from "./protocol-fields";
import { projectInstructionOverrides } from "./project-instructions";

const discussionThreadSource = "principia-ashtray-discussion";
const discussionInstructions =
  "Answer questions about the saved Ashtray draft in plain language. Treat the earlier conversation and supplied context as background. Use the supplied draft as the version to discuss.";

interface DiscussionRecord extends DraftDiscussion, DiscussionQuestion {
  readonly sourceThreadId: string;
  readonly posted: boolean;
  readonly forked?: boolean;
  readonly firstTurnId?: string;
}

interface DraftDiscussionStorage {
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
  readonly threadId: string;
  readonly turnId: string;
  readonly cwd: string;
}

interface DiscussionSeed {
  readonly sourceThreadId: string;
  readonly draftName: string;
  readonly text: string;
  readonly fork?: DiscussionFork;
}

const discussionPreview = ({ question }: Pick<DiscussionQuestion, "question">): string =>
  (question.trim() || "Draft discussion").slice(0, PREVIEW_LENGTH).toWellFormed();

const discussionSeed = (
  sourceThreadId: string,
  draft: DeepReadonly<AshtrayDraft>,
  { fork, original }: Readonly<{ fork?: DiscussionFork; original?: string }>,
): DiscussionSeed => {
  const parts = [];
  if (hasText(original)) {
    parts.push("## Original request", original);
  }
  parts.push("## Saved Ashtray draft", JSON.stringify(draft, draftFields, JSON_INDENT));
  return { draftName: draft.name, fork, sourceThreadId, text: parts.join("\n\n") };
};

const forkDiscussion = async (
  transport: Readonly<Pick<CodexTransport, "request">>,
  { folder, fork, instructions, model }: DeepReadonly<{
    folder?: ProjectFolder; fork: DiscussionFork; instructions: ProjectInstructions | null; model?: string;
  }>,
): Promise<FreshChat> => {
  await checkProjectPath(fork.cwd);
  if (folder) {
    verifyProjectCwd(fork.cwd, folder);
  }
  const { approvalPolicy, cwd, model: effectiveModel, reasoningEffort, sandbox, thread } = await transport.request("thread/fork", {
    approvalPolicy: "never",
    cwd: fork.cwd,
    ...projectInstructionOverrides(Boolean(folder), instructions, discussionInstructions),
    ephemeral: false,
    excludeTurns: true,
    lastTurnId: fork.turnId,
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
    throw new Error("Codex could not start a read-only discussion in the draft’s working directory.");
  }
  return { chat: { ...summarize(thread), model: effectiveModel, reasoningEffort }, cwd };
};

export {
  type DiscussionContinuation,
  type DiscussionFork,
  type DiscussionRecord,
  type DiscussionSeed,
  type DraftDiscussionStorage,
  discussionInstructions,
  discussionPreview,
  discussionSeed,
  discussionThreadSource,
  forkDiscussion,
};
