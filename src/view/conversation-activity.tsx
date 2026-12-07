import type { ActivityMessage } from "./snapshots";
import type { AppBridge } from "#src/shared/rpc";
import { CopyMessage } from "./copy-message";
import { MessageImages } from "./message-images";
import type React from "react";

const activityStatus = {
  completed: "Completed",
  declined: "Declined",
  failed: "Failed",
  interrupted: "Stopped",
  running: "In progress",
};

const ActivityRow = ({ message, copyMessageText }: {
  readonly message: ActivityMessage;
  readonly copyMessageText: AppBridge["copyMessageText"];
}): React.ReactNode => {
  const { commentary, label, status } = message.activity;
  const activityHeading = <p className="activity-heading">
    <span className="activity-label">{label}</span>
    <span>{activityStatus[status]}</span>
  </p>;
  return <div className="message message-activity">
    {activityHeading}
    <MessageImages images={message.images} />
    {message.text && <p className="activity-detail">{message.text}</p>}
    {commentary && message.text && <div className="message-actions">
      <CopyMessage text={message.text} copyMessageText={copyMessageText} />
    </div>}
  </div>;
};

export { ActivityRow };
