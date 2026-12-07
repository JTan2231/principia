import { Icon } from "./icon";
import React from "react";
import type { TeleteAttentionDismissal } from "#src/shared/telete-dashboard";
import type { TeleteRowData } from "./telete-rows";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { messageFor } from "./feed";
import { observationTime } from "./telete-observation";

interface TeleteJobAction {
  readonly openSourceChat: (threadId: string) => void;
}

interface TeleteJobActions extends TeleteJobAction {
  readonly dismissTeleteAttention: DismissAttention;
}

type DismissAttention = (target: Readonly<TeleteAttentionDismissal>) => Promise<void>;

const openChatLabel = "Open chat";
const staleLabel = "Out of date";

const memberList = (members: readonly string[]): React.JSX.Element | false => members.length > 0 &&
  <ul className="telete-release-members" aria-label="Release members">
    {members.map(member => <li key={member}>{member}</li>)}
  </ul>;

const useDismissal = (dismissal: Readonly<TeleteAttentionDismissal> | undefined, dismissTeleteAttention: DismissAttention): {
  readonly dismiss: () => void;
  readonly error: string;
  readonly label: string;
  readonly pending: boolean;
} => {
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState("");
  const applyDismissal = React.useCallback(async (target: Readonly<TeleteAttentionDismissal>): Promise<void> => {
    setPending(true);
    setError("");
    try {
      await dismissTeleteAttention(target);
    } catch (error_) {
      setError(messageFor(error_));
    }
    setPending(false);
  }, [dismissTeleteAttention]);
  const dismiss = React.useCallback((): void => {
    if (dismissal && !pending) { void applyDismissal(dismissal); }
  }, [applyDismissal, dismissal, pending]);
  let label = "Dismiss";
  if (pending) { label = "Dismissing…"; }
  return { dismiss, error, label, pending };
};

const TeleteJobRow = ({ row, repository, stale, showDate, openSourceChat, dismissTeleteAttention }: TeleteJobActions & {
  readonly row: TeleteRowData;
  readonly repository: string;
  readonly stale: boolean;
  readonly showDate: boolean;
}): React.JSX.Element => {
  const { dismissal, members = [], notes = [], status, threadId, title, tone, updatedAt } = row;
  const { dismiss, error, label, pending } = useDismissal(dismissal, dismissTeleteAttention);
  const open = React.useCallback((): void => {
    if (hasText(threadId)) { openSourceChat(threadId); }
  }, [openSourceChat, threadId]);
  const openButton = hasText(threadId) && <button className="telete-job-link" type="button" onClick={open} aria-label={`${openChatLabel} for ${title}`}>
    {openChatLabel} <Icon name="chevron" size={14} />
  </button>;
  const dismissButton = dismissal && <button className="telete-job-link" type="button" disabled={pending} onClick={dismiss}
    aria-label={`${label} ${status} for ${title}`}>
    {label}
  </button>;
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
      {hasText(error) && <span className="telete-dashboard-error" role="alert">{error}</span>}
    </div>
    {(hasText(threadId) || isDefined(dismissal)) && <div className="telete-job-actions">{openButton}{dismissButton}</div>}
  </div>;
};

export { type TeleteJobAction, type TeleteJobActions, TeleteJobRow };
