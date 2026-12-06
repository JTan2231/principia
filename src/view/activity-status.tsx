import type React from "react";
import { hasText } from "#src/shared/text";

const ActivityStatus = ({ label }: { readonly label: string | null }): React.ReactNode => {
  let statusClass = "visually-hidden";
  if (hasText(label)) { statusClass = "generation-status"; }
  return <output className={statusClass}>
    {hasText(label) && <span className="generation-dot" aria-hidden="true" />}
    {label}
  </output>;
};

export { ActivityStatus };
