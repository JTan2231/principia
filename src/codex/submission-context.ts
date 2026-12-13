import type { AshtrayChat, PermissionMode, ProjectFolder } from "#src/shared/rpc";
import type { DiscussionContinuation, DiscussionSeed } from "./draft-discussion";
import type { Params, ProjectInstructions } from "./service-types";
import { nullable, optional } from "./protocol-fields";
import type { AttachmentInput } from "./ashtray-input";
import type { DeepReadonly } from "#src/shared/readonly";
import type { LiveTranscript } from "./transcript";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import { realpath } from "node:fs/promises";
import { verifyProjectCwd } from "./projects";

type TurnMode = ConstructorParameters<typeof LiveTranscript>[0];

interface Context {
  readonly input: Params<"send">;
  readonly attachments?: readonly AttachmentInput[];
  readonly clientId: string;
  readonly folder: ProjectFolder | undefined;
  readonly instructions: ProjectInstructions | null;
  readonly draftingInstructions?: string;
  readonly cwd: string;
  readonly mode: TurnMode;
  readonly attempt: AshtrayChat | undefined;
  readonly previousDraft?: AshtrayChat;
  readonly permissions: PermissionMode;
  readonly ciScope: ManagedCiScope | undefined;
  readonly discussion: DiscussionSeed | undefined;
  readonly discussionContinuation: DiscussionContinuation | undefined;
}

const draftAttempt = (
  ashtray: DeepReadonly<AshtrayChat | undefined>,
  { clientId, permissions, projectId }: Readonly<{ clientId: string; permissions: PermissionMode; projectId?: string }>,
): AshtrayChat | undefined => {
  if (ashtray?.draft && ashtray.type !== "ashtray-observation") {
    return ashtray;
  }
  if (ashtray) {
    return { clientId, draft: nullable(), originalDraftPermissions: permissions, permissions, projectId: nullable(projectId), type: ashtray.type };
  }
  return optional();
};

const submissionMode = (ashtray?: DeepReadonly<AshtrayChat>): TurnMode => {
  if (ashtray?.draft && ashtray.type !== "ashtray-observation") {
    return "implementing";
  }
  if (ashtray) {
    return "drafting";
  }
  return "chat";
};

const verifyAssignment = async (
  { folder, cwd, fresh }: DeepReadonly<{ folder?: ProjectFolder; cwd: string; fresh: boolean }>,
  current: DeepReadonly<{ cwd: string; chat: { projectId?: string | null } }>,
): Promise<void> => {
  if (nullable(current.chat.projectId) !== nullable(folder?.id)) {
    throw new Error("This chat’s project changed. Reopen the chat and try again.");
  }
  if (folder) {
    verifyProjectCwd(current.cwd, folder);
  } else if (fresh && current.cwd !== cwd && current.cwd !== (await realpath(cwd))) {
    throw new Error("Codex could not use the default working directory. Start a new chat to try again.");
  }
};

export { type Context, type TurnMode, draftAttempt, submissionMode, verifyAssignment };
