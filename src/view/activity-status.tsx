import type React from "react";
import { hasText } from "#src/shared/text";

const ActivityStatus = ({ label, announcementOnly }: {
  readonly label: string;
  readonly announcementOnly: boolean;
}): React.ReactNode => {
  const visible = hasText(label) && !announcementOnly;
  let statusClass = "visually-hidden";
  if (visible) { statusClass = "generation-status"; }
  return <output className={statusClass}>
    {visible && <span className="generation-dot" aria-hidden="true" />}
    {label}
  </output>;
};

export { ActivityStatus };
