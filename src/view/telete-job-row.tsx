import type { DeepReadonly } from "#src/shared/readonly";
import { Icon } from "./icon";
import React from "react";
import type { TeleteDashboardJob } from "#src/shared/telete-dashboard";
import { hasText } from "#src/shared/text";
import { jobPhase } from "./ci-run-status";

interface TeleteJobEntry {
  readonly job: DeepReadonly<TeleteDashboardJob>;
  readonly queueId: string;
  readonly repository: string;
}

interface TeleteJobAction {
  readonly openSourceChat: (threadId: string) => void;
}

const openChatLabel = "Open chat";
const unavailableChatLabel = "Chat unavailable";

const jobDetails = (job: DeepReadonly<TeleteDashboardJob>, repository: string): React.JSX.Element =>
  <>
    <span className="telete-job-identity">
      <strong>{job.id}</strong>
      <span>{repository}</span>
    </span>
    <span className="telete-job-phase">{jobPhase(job)}</span>
  </>;

const TeleteJobRow = ({ entry: { job, repository }, openSourceChat }: TeleteJobAction & {
  readonly entry: TeleteJobEntry;
}): React.ReactNode => {
  const { threadId } = job;
  const openChat = React.useCallback(() => {
    if (hasText(threadId)) { openSourceChat(threadId); }
  }, [openSourceChat, threadId]);
  const details = jobDetails(job, repository);
  if (hasText(threadId)) {
    const link = <span className="telete-job-link">{openChatLabel} <Icon name="chevron" size={14} /></span>;
    return <button type="button" className="telete-job-row" onClick={openChat}>{details}{link}</button>;
  }
  return <div className="telete-job-row">
    {details}
    <span className="telete-job-no-chat">{unavailableChatLabel}</span>
  </div>;
};

export { type TeleteJobAction, type TeleteJobEntry, TeleteJobRow };
