import type { AppState, QuotaLimit } from "#src/shared/rpc";
import React from "react";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";

const minutesPerHour = 60;
const minutesPerDay = 1440;
const minutesPerWeek = 10_080;
const millisecondsPerSecond = 1000;
const fullQuotaPercent = 100;
const resetFormat = new Intl.DateTimeFormat([], {
  day: "numeric", hour: "numeric", minute: "2-digit", month: "short", timeZoneName: "short",
});
const quotaKinds = { primary: "Primary quota", secondary: "Secondary quota" };

const windowLabel = ({ kind, windowDurationMins: minutes }: QuotaLimit["windows"][number]): string => {
  if (minutes === null) { return quotaKinds[kind]; }
  if (minutes === minutesPerWeek) { return "Weekly quota"; }
  if (minutes % minutesPerDay === 0) { return `${minutes / minutesPerDay}-day quota`; }
  if (minutes % minutesPerHour === 0) { return `${minutes / minutesPerHour}-hour quota`; }
  return `${minutes}-minute quota`;
};

const resetTime = (seconds: number | null): React.ReactNode => {
  if (seconds === null) { return false; }
  const date = new Date(seconds * millisecondsPerSecond);
  if (!Number.isFinite(date.getTime())) { return false; }
  return <time dateTime={date.toISOString()}>{`Resets ${resetFormat.format(date)}`}</time>;
};

const quotaRows = ({ id, name, windows }: QuotaLimit): React.JSX.Element[] => {
  let limitName = name;
  if (!hasText(limitName) && id !== "codex") { limitName = id; }
  return windows.map(window => {
    let label = windowLabel(window);
    if (hasText(limitName)) { label = `${limitName} · ${label}`; }
    return <li key={`${id}-${window.kind}`}>
      <div className="quota-balance">
        <span>{label}</span>
        <strong>{`${fullQuotaPercent - window.usedPercent}% remaining`}</strong>
      </div>
      {resetTime(window.resetsAt)}
    </li>;
  });
};

const SidebarQuota = ({ quota }: { readonly quota: AppState["quota"] }): React.ReactNode => {
  if (!isDefined(quota)) { return false; }
  if (quota !== "unavailable") {
    const rows = quota.flatMap(limit => quotaRows(limit));
    if (rows.length > 0) { return <ul className="account-quota" aria-label="Codex subscription quota">{rows}</ul>; }
  }
  const unavailable = "Quota unavailable";
  return <p className="account-quota">{unavailable}</p>;
};

export { SidebarQuota };
