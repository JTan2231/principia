import { activityStatus, labels } from "./labels";
import type { DeepReadonly } from "#src/shared/readonly";
import { Icon } from "./icon";
import type { JobNode } from "./active-job-tree";
import React from "react";
import { hasText } from "#src/shared/text";

interface TeleteJobAction {
  readonly openSourceChat: (threadId: string) => void;
}

const staleLabel = "Out of date";
const openLabel = "Open chat";

interface RowProps extends TeleteJobAction {
  readonly node: DeepReadonly<JobNode>;
}

const jobHeading = ({ title, type }: Pick<JobNode, "title" | "type">): React.JSX.Element =>
  <div className="telete-job-heading">
    <h2 title={title}>{title}</h2>
    <span className="telete-job-type">{type}</span>
  </div>;

const preview = (label: string, text: string): React.JSX.Element =>
  <span className="telete-job-preview" title={text}><strong>{label}</strong>{labels.separator}{text}</span>;

const activityText = ({ label, status, text }: NonNullable<JobNode["activity"]>): string =>
  [label, status && activityStatus[status], text].filter(Boolean).join(labels.separator);

const jobDetails = (node: DeepReadonly<JobNode>, open: () => void): React.JSX.Element => {
  const { activity, message, details, status, stale, chatId, title, tone } = node;
  const identity = <div className="telete-job-identity">
    {jobHeading(node)}
    {activity && preview(labels.activity, activityText(activity))}
    {hasText(message) && preview(labels.message, message)}
    {details.map(detail => <span key={detail}>{detail}</span>)}
  </div>;
  const state = <div className="telete-job-status">
    {hasText(status) && <span data-ci-status={tone}>{status}</span>}
    {stale && <span className="telete-job-stale">{staleLabel}</span>}
  </div>;
  const link = hasText(chatId) && <button className="telete-job-link" type="button" onClick={open}
    aria-label={`Open chat for ${title}`}>
    {openLabel} <Icon name="chevron" size={14} />
  </button>;
  return <div className="telete-job-row" data-job-id={node.id}>{identity}{state}{link}</div>;
};

const TeleteJobRow = ({ node, openSourceChat }: RowProps): React.JSX.Element => {
  const { children, title, chatId } = node;
  const open = React.useCallback((): void => {
    if (hasText(chatId)) { openSourceChat(chatId); }
  }, [openSourceChat, chatId]);
  const list = children.length > 0 && <ul className="telete-job-list" aria-label={`Jobs under ${title}`}>
    {children.map(child => <TeleteJobRow key={child.id} node={child} openSourceChat={openSourceChat} />)}
  </ul>;
  return <li>{jobDetails(node, open)}{list}</li>;
};

export { type TeleteJobAction, TeleteJobRow };
