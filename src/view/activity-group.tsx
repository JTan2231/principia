import type { ActivityGroupEntry } from "./conversation";
import { ActivityRow } from "./conversation-activity";
import type { AppBridge } from "#src/shared/rpc";
import type React from "react";

const lastActivityIndex = -1;

const ActivityGroup = ({ group, copyMessageText }: {
  readonly group: ActivityGroupEntry;
  readonly copyMessageText: AppBridge["copyMessageText"];
}): React.ReactNode => {
  const { messages } = group;
  const latest = messages.at(lastActivityIndex) ?? messages[0];
  const { status, label, runningLabel } = latest.activity;
  let summary = label;
  if (status === "running") { summary = `${runningLabel}…`; }
  return <details data-group-id={group.id} className="activity-group">
    <summary data-message-id={`group:${group.id}`}>{summary}</summary>
    <div className="activity-group-rows">
      {messages.map(message => <ActivityRow key={message.id} message={message} copyMessageText={copyMessageText} />)}
    </div>
  </details>;
};

export { ActivityGroup };
