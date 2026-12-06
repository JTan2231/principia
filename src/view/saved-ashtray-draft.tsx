import { AshtrayDraftView } from "./ashtray-draft-view";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ManagedCiView } from "./managed-ci-view";
import type React from "react";

const SavedAshtrayDraft = ({ workspace }: { readonly workspace: ChatWorkspace }) : React.ReactNode  => {
  const { ashtrayDraft, review, ci } = workspace.conversation;
const { implementationId } = workspace.feeds;
const { openChatLink } = workspace.actions;
  if (!ashtrayDraft) {return null;}
  return <AshtrayDraftView key={ashtrayDraft.name} draft={ashtrayDraft}
    openLink={openChatLink} review={review.editor}>
    <ManagedCiView runs={ci.runs} approved={Boolean(implementationId)} act={ci.act} error={ci.readError} />
  </AshtrayDraftView>;
};

export { SavedAshtrayDraft };
