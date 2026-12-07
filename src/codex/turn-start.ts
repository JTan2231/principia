import { ashtrayImplementationInstructions, ashtrayManagedImplementationInstructions } from "./ashtray";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DiscussionRecord } from "./draft-discussion";
import type { ImageInput } from "./ashtray-input";
import type { Methods } from "./rpc-methods";
import type { PermissionMode } from "#src/shared/rpc";
import type { SandboxPolicy } from "./generated/v2/SandboxPolicy";
import type { UserInput } from "./generated/v2/UserInput";
import { hasText } from "#src/shared/text";

type StartParams = Methods["turn/start"][0];
type OutputSchema = StartParams["outputSchema"];

interface Dispatch {
  readonly threadId: string;
  readonly collaborationMode?: DeepReadonly<CollaborationMode>;
  readonly imageInputs?: readonly ImageInput[];
  readonly worktree?: string;
  readonly outputSchema?: OutputSchema;
  readonly discussion?: DiscussionRecord;
}

const implementationMode = (model: string | null | undefined, effort: string | null, managed: boolean): CollaborationMode => {
  if (!hasText(model)) {
    throw new Error("Codex could not determine the draft's model.");
  }
  let developerInstructions = ashtrayImplementationInstructions;
  if (managed) {
    developerInstructions = ashtrayManagedImplementationInstructions;
  }
  // Resume leaves historical developer instructions in the conversation.
  return { mode: "default", settings: { developer_instructions: developerInstructions, model, reasoning_effort: effort } };
};

const sandboxPolicyFor = (permissions: PermissionMode, cwd: string): SandboxPolicy => {
  if (permissions === "full-access") {
    return { type: "dangerFullAccess" };
  }
  if (permissions === "ask") {
    return {
      excludeSlashTmp: false,
      excludeTmpdirEnvVar: false,
      networkAccess: false,
      type: "workspaceWrite",
      writableRoots: [cwd],
    };
  }
  return { networkAccess: false, type: "readOnly" };
};

const turnInput = (text: string, images: DeepReadonly<Dispatch["imageInputs"]>, context?: string): UserInput[] => {
  const parts: UserInput[] = [];
  if (text.trim()) {
    parts.push({ text, text_elements: [], type: "text" });
  }
  if (hasText(context)) {
    parts.push({ text: context, text_elements: [], type: "text" });
  }
  return [...parts, ...(images ?? [])];
};

const startParams = (
  {
    input,
    permissions,
    cwd,
    clientId,
    discussion,
  }: DeepReadonly<{
    input: { text: string; effort?: string; model?: string; threadId?: string };
    permissions: PermissionMode;
    cwd: string;
    clientId: string;
    discussion?: { text: string };
  }>,
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Forward the pinned recursive JSON schema to the transport.
  { threadId, collaborationMode, worktree, outputSchema, imageInputs }: Dispatch,
): StartParams => ({
  approvalPolicy: "never",
  ...(permissions === "ask" && { approvalPolicy: "on-request", approvalsReviewer: "user" }),
  clientUserMessageId: clientId,
  collaborationMode,
  cwd: worktree,
  ...(!collaborationMode && { effort: input.effort }),
  input: turnInput(input.text, imageInputs, discussion?.text),
  ...(!collaborationMode && hasText(input.threadId) && { model: input.model }),
  outputSchema,
  sandboxPolicy: sandboxPolicyFor(permissions, worktree ?? cwd),
  summary: "auto",
  threadId,
});

type StartedTurn = Methods["turn/start"][1];

export { type Dispatch, type StartedTurn, implementationMode, startParams };
