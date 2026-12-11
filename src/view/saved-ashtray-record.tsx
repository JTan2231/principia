import { AshtrayDraftView } from "./ashtray-draft-view";
import { AshtrayObservationView } from "./ashtray-observation-view";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ManagedCiView } from "./managed-ci-view";
import type React from "react";

const SavedAshtrayRecord = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const {
    actions: { openChatLink },
    conversation: { ashtrayDraft, ashtrayObservation, draftApproved, review, ci },
  } = workspace;
  if (ashtrayObservation) {
    return <AshtrayObservationView key={ashtrayObservation.name} observation={ashtrayObservation} openLink={openChatLink} />;
  }
  if (!ashtrayDraft) { return false; }
  return <AshtrayDraftView key={ashtrayDraft.name} draft={ashtrayDraft}
    openLink={openChatLink} review={review.editor}>
    <ManagedCiView runs={ci.runs} approved={draftApproved} act={ci.act} error={ci.readError} jobReports={ci.jobReports} />
  </AshtrayDraftView>;
};

export { SavedAshtrayRecord };
