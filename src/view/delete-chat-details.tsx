import type { ChatDeletionFork } from "#src/shared/rpc";
import { ChatTitle } from "./chat-title";
import type { DeleteConfirmation } from "./chat-deletion";
import React from "react";
import { labels } from "./labels";

const forkTypes = {
  "ashtray-revision": labels.draftRevision,
  chat: labels.chat,
  "draft-discussion": labels.draftDiscussion,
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
  const hasAshtrayChat = chat.type === "ashtray" || preview?.forks.some(fork => fork.type !== "chat") === true;
  let notice: string = labels.deleteChatNotice;
  if (preview && preview.forks.length > 0) { notice = labels.deleteChatAndForksNotice; }
  return <>
    <p><ChatTitle chat={chat} /></p>
    {forkList(labels.deletedForks, deletedForks)}
    {!preview && busy && <output>{labels.checkingForks}</output>}
    {preview && <>
      <p>{notice}</p>
      {forkList(labels.forksToDelete, preview.forks)}
      {hasAshtrayChat && <p>{labels.savedDraftNotice}</p>}
    </>}
  </>;
};

export { DeleteChatDetails };
