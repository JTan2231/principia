import { AshtrayDraftView } from "./ashtray-draft-view";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ManagedCiView } from "./managed-ci-view";
import type React from "react";
import { isDefined } from "#src/shared/optional";

const SavedAshtrayDraft = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { ashtrayDraft, review, ci } = workspace.conversation;
  const { activeChat, ashtray } = workspace.feeds;
  const { openChatLink } = workspace.actions;
  if (!ashtrayDraft) { return false; }
  let approved = activeChat?.approved === true;
  if (isDefined(ashtray?.approvedDraftName)) { approved = ashtray.approvedDraftName === ashtrayDraft.name; }
  return <AshtrayDraftView key={ashtrayDraft.name} draft={ashtrayDraft}
    openLink={openChatLink} review={review.editor}>
    <ManagedCiView runs={ci.runs} approved={approved} act={ci.act} error={ci.readError} jobReports={ci.jobReports} />
  </AshtrayDraftView>;
};

export { SavedAshtrayDraft };
