import type { ChatWorkspace } from "./use-chat-workspace";
import type { DraftDiscussion } from "#src/shared/rpc";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { useFeed } from "./feed";

interface DiscussionControlsProps {
  readonly source: ChatWorkspace;
  readonly sourceId: string;
  readonly discussion: ChatWorkspace;
}

const titleFor = (createdAt: number, chat?: ChatWorkspace["feeds"]["activeChat"]): string => {
  const title = chat?.name ?? chat?.preview.trim();
  if (hasText(title)) { return title; }
  return new Date(createdAt).toLocaleString();
};

const useDiscussions = ({ source, sourceId, discussion }: DiscussionControlsProps): {
  readonly saved: readonly DraftDiscussion[];
  readonly selected?: DraftDiscussion;
  readonly error?: string;
  readonly retry: () => void;
} => {
  const { bridge, connection, feeds: { deletedChats } } = source;
  const { closeChat, selectedId } = discussion.navigation;
  const read = React.useCallback(async () => bridge.listDraftDiscussions({ threadId: sourceId }), [bridge, sourceId]);
  const { busy, error, load, pages } = useFeed({ key: sourceId, read, ready: connection.ready, revision: connection.revision });
  const saved = pages.at(0)?.filter(({ threadId }) => !deletedChats.has(threadId)) ?? [];
  const selected = saved.find(item => item.threadId === selectedId);
  const lastListedId = React.useRef("");
  React.useEffect(() => {
    if (selected) {
      lastListedId.current = selected.threadId;
    } else if (!busy && !hasText(error) && hasText(selectedId) && lastListedId.current === selectedId) {
      closeChat(selectedId);
    }
  }, [busy, closeChat, error, selected, selectedId]);
  const retry = React.useCallback(() => { void load(); }, [load]);
  return { error, retry, saved, selected };
};

const DraftDiscussionControls = (props: DiscussionControlsProps): React.ReactNode => {
  const { source: { feeds }, discussion } = props;
  const { newChat, openChat, selectedId, submission } = discussion.navigation;
  const { error, retry, saved, selected } = useDiscussions(props);
  const revision = selected?.draftName ?? discussion.feeds.activeChat?.draftDiscussion?.draftName;
  const handleSelect = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const id = event.currentTarget.value;
    if (hasText(id)) { openChat({ id, projectId: feeds.projectId }); }
    else { newChat(); }
  }, [feeds.projectId, newChat, openChat]);
  const options = saved.map(({ threadId, createdAt }) =>
    <option key={threadId} value={threadId}>{titleFor(createdAt, feeds.listedChats.get(threadId))}</option>);
  const select = <select className="settings-picker" title={labels.savedDiscussions}
    value={selectedId ?? ""} disabled={submission?.pending === true} onChange={handleSelect}>
    <option value="">{labels.newDiscussion}</option>
    {hasText(selectedId) && !selected && <option value={selectedId}>{labels.draftDiscussion}</option>}
    {options}
  </select>;
  const retryNotice = hasText(error) && <p role="alert">{error} <button type="button" className="text-button" onClick={retry}>{labels.retry}</button></p>;
  const picker = (saved.length > 0 || hasText(selectedId)) && <label>{labels.savedDiscussions}{select}</label>;
  return <div className="draft-discussion-controls">
    {picker}
    {hasText(revision) && <p>{labels.draftRevision} <code>{revision}</code></p>}
    {retryNotice}
  </div>;
};

export { DraftDiscussionControls };
