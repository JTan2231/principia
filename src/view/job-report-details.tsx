import type { JobReportSnapshot } from "./use-job-reports";
import type { ManagedCiSummary } from "./snapshots";
import type React from "react";
import { hasText } from "#src/shared/text";
import { jobReportIsStale } from "#src/shared/managed-ci";
import { labels } from "./labels";
import { observationTime } from "./telete-observation";

type Report = NonNullable<JobReportSnapshot["report"]>;
type TimelineEntry = Report["content"]["timeline"][number];

const eventTime = ({ timestamp, timeKind }: TimelineEntry): React.ReactNode => {
  if (timeKind === "unknown" || !hasText(timestamp)) { return "Time unavailable"; }
  const milliseconds = Date.parse(timestamp);
  let time: React.ReactNode = timestamp;
  if (!Number.isNaN(milliseconds)) { time = observationTime(milliseconds); }
  return <>{time}{timeKind === "estimated" && " (estimated)"}</>;
};

const JobReportDetails = ({ report, run }: { readonly report: Report; readonly run: ManagedCiSummary; }): React.ReactNode => {
  const { currentState, gaps, reason, timeline } = report.content;
  const observedAt = run.job?.observedAt ?? run.lastChecked ?? 0;
  const stale = Boolean(run.job && observedAt >= report.observedAt && jobReportIsStale(report.job, run.job));
  const events = timeline.map((entry, index) => (
    // oxlint-disable-next-line react/no-array-index-key -- Report entries are a static sequence, and two records can have the same time and description.
    <li key={index}><small>{eventTime(entry)}</small><p>{entry.description}</p></li>
  ));
  const gapItems = gaps.length > 0 && <ul>{[...new Set(gaps)].map(gap => <li key={gap}>{gap}</li>)}</ul>;
  return <section className="ci-job-report" aria-label={labels.jobReport}>
    <div className="ci-report-heading">
      <h3>{labels.jobReport}</h3>
      <small>{labels.jobReportAsOf}{observationTime(report.observedAt)}</small>
      {stale && <span className="ci-report-stale">{labels.jobReportStale}</span>}
    </div>
    {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Give keyboard users access to the scrollable report. */}
    <div className="ci-report-body" tabIndex={0}>
      <p>{currentState}</p>
      {hasText(reason) && <p>{reason}</p>}
      <h4>{labels.timeline}</h4>
      {events.length > 0 && <ol>{events}</ol>}
      {events.length === 0 && <p>{labels.timelineUnavailable}</p>}
      {gaps.length > 0 && <h4>{labels.evidenceGaps}</h4>}
      {gapItems}
    </div>
  </section>;
};

export { JobReportDetails };
