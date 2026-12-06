import type { ActivityMessage } from "./snapshots";
import type React from "react";

const activityStatus = {
  completed: "Completed",
  declined: "Declined",
  failed: "Failed",
  interrupted: "Stopped",
  running: "In progress",
};

const ActivityRow = ({ message }: { readonly message: ActivityMessage }) : React.ReactNode  => {
  const { label, status } = message.activity;
  return <div className="message message-activity">
    <p className="activity-heading">
      <span className="activity-label">{label}</span>
      <span>{activityStatus[status]}</span>
    </p>
    {message.text && <p className="activity-detail">{message.text}</p>}
  </div>;
};

export { ActivityRow };
