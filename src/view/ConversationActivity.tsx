import type { ActivityMessage, AshtrayRevision } from "../shared/rpc";

const activityStatus = {
  running: "In progress",
  completed: "Completed",
  failed: "Failed",
  declined: "Declined",
  interrupted: "Stopped",
};

export function ActivityRow({ message }: { message: ActivityMessage }) {
  const { label, status } = message.activity;
  return <div className="message message-activity">
    <p className="activity-heading">
      <span className="activity-label">{label}</span>
      <span>{activityStatus[status]}</span>
    </p>
    {message.text && <p className="activity-detail">{message.text}</p>}
  </div>;
}

export function ActivityStatus({ label }: { label: string | null }) {
  return <output className={label ? "generation-status" : "visually-hidden"}>
    {label && <span className="generation-dot" aria-hidden="true" />}
    {label}
  </output>;
}

export function RevisionActivity({ revision }: { revision: AshtrayRevision }) {
  const result = revision.phase === "completed" ? "Revised draft saved." :
    revision.phase === "interrupted" ? "Revision stopped." : null;
  return <article className="turn" aria-label="Draft revision">
    <h3 className="revision-log-heading">Draft revision</h3>
    {revision.activity?.map(message => <ActivityRow key={message.id} message={message} />)}
    {revision.error && <p className="generation-error" role="alert">{revision.error}</p>}
    <output className={result ? "turn-state" : "visually-hidden"}>{result}</output>
  </article>;
}
