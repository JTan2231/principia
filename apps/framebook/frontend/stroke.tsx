import type { Point } from "#framebook/core/model";
import type React from "react";

const Stroke = ({ points }: { readonly points: readonly Point[] }): React.ReactNode => {
  const first = points.at(0);
  if (!first) { return false; }
  if (points.every(point => point.x === first.x && point.y === first.y)) {
    return <circle cx={first.x} cy={first.y} r="2" fill="red" />;
  }
  return <polyline points={points.map(point => `${point.x},${point.y}`).join(" ")}
    fill="none" stroke="red" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />;
};

export { Stroke };
