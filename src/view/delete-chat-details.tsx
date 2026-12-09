import type { ChatDeletionFork } from "#src/shared/rpc";
import { ChatTitle } from "./chat-title";
import type { DeleteConfirmation } from "./chat-deletion";
import React from "react";
import { labels } from "./labels";

const forkTypes = {
  "ashtray-revision": labels.draftRevision,
  chat: labels.chat,
  "draft-discussion": labels.draftDiscussion,
  "observation-discussion": labels.observationDiscussion,
} as const;

const forkList = (title: string, forks: readonly Readonly<ChatDeletionFork>[]): React.ReactNode => {
  if (forks.length === 0) { return false; }
  return <div>
    <p>{title}</p>
    <ul className="delete-chat-forks" aria-label={title}>{forks.map(fork =>
      <li key={fork.id}>{fork.name}{labels.separator}{forkTypes[fork.type]}{fork.archived && `${labels.separator}${labels.archived}`}</li>)}</ul>
  </div>;
};

const DeleteChatDetails = ({ choice, busy }: { readonly choice: DeleteConfirmation; readonly busy: boolean }): React.ReactNode => {
  const { chat, deletedForks = [], preview } = choice;
  const forks = preview?.forks ?? [];
  const hasDraft = chat.type === "ashtray" || forks.some(fork => fork.type === "ashtray-revision" || fork.type === "draft-discussion");
  const hasObservation = chat.type === "ashtray-observation" || forks.some(fork => fork.type === "observation-discussion");
  let notice: string = labels.deleteChatNotice;
  if (preview && preview.forks.length > 0) { notice = labels.deleteChatAndForksNotice; }
  return <>
    <p><ChatTitle chat={chat} /></p>
    {forkList(labels.deletedForks, deletedForks)}
    {!preview && busy && <output>{labels.checkingForks}</output>}
    {preview && <>
      <p>{notice}</p>
      {forkList(labels.forksToDelete, preview.forks)}
      {hasDraft && <p>{labels.savedDraftNotice}</p>}
      {hasObservation && <p>{labels.savedObservationNotice}</p>}
    </>}
  </>;
};

export { DeleteChatDetails };
