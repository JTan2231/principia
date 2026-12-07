import { Icon } from "./icon";
import React from "react";
import type { TeleteRowData } from "./telete-rows";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { observationTime } from "./telete-observation";

interface TeleteJobAction {
  readonly openSourceChat: (threadId: string) => void;
}

const openChatLabel = "Open chat";
const staleLabel = "Out of date";

const memberList = (members: readonly string[]): React.JSX.Element | false => members.length > 0 &&
  <ul className="telete-release-members" aria-label="Release members">
    {members.map(member => <li key={member}>{member}</li>)}
  </ul>;

const TeleteJobRow = ({ row, repository, stale, showDate, openSourceChat }: TeleteJobAction & {
  readonly row: TeleteRowData;
  readonly repository: string;
  readonly stale: boolean;
  readonly showDate: boolean;
}): React.JSX.Element => {
  const { members = [], notes = [], status, threadId, title, tone, updatedAt } = row;
  const open = React.useCallback((): void => {
    if (hasText(threadId)) { openSourceChat(threadId); }
  }, [openSourceChat, threadId]);
  return <div className="telete-job-row">
    <div className="telete-job-identity">
      <strong>{title}</strong>
      <span>{repository}</span>
      {memberList(members)}
      {showDate && isDefined(updatedAt) && <span>{observationTime(updatedAt)}</span>}
      {notes.map(note => <span key={note}>{note}</span>)}
    </div>
    <div className="telete-job-status">
      {hasText(status) && <span data-ci-status={tone}>{status}</span>}
      {stale && <span className="telete-job-stale">{staleLabel}</span>}
    </div>
    {hasText(threadId) && <button className="telete-job-link" type="button" onClick={open} aria-label={`${openChatLabel} for ${title}`}>
      {openChatLabel} <Icon name="chevron" size={14} />
    </button>}
  </div>;
};

export { type TeleteJobAction, TeleteJobRow };
