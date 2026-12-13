import { AshtrayDraftView } from "./ashtray-draft-view";
import { AshtrayObservationView } from "./ashtray-observation-view";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ManagedCiView } from "./managed-ci-view";
import React from "react";

const activeRecord = (workspace: ChatWorkspace): React.JSX.Element | false => {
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

// Keep the last loaded record while its tab is inactive or reloading.
// A new record name replaces the keyed view and starts a fresh review.
const RecordPage = ({ record }: { readonly record: React.ReactNode }): React.ReactNode => {
  const [last, setLast] = React.useState(record);
  if (record !== false && record !== last) { setLast(record); }
  if (last === false) { return false; }
  let mode: "hidden" | "visible" = "visible";
  if (record === false) { mode = "hidden"; }
  return <React.Activity mode={mode}>{last}</React.Activity>;
};

const SavedAshtrayRecord = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { activeTabId, tabs } = workspace.navigation;
  return tabs.map(tab => (tab.view.kind === "chat" || tab.view.kind === "first-send") &&
    <RecordPage key={tab.id} record={tab.id === activeTabId && activeRecord(workspace)} />);
};

export { SavedAshtrayRecord };
