import { Icon } from "./icon";
import React from "react";

const systemStep = 1;
const axisLabels = { columns: "Columns", rows: "Rows" } as const;

const DraftMatrixAxis = ({ axis, offset, size, total, select }: {
  readonly axis: keyof typeof axisLabels;
  readonly offset: number;
  readonly size: number;
  readonly total: number;
  readonly select: (offset: number) => void;
}): React.ReactNode => {
  const previous = React.useCallback(() => { select(offset - systemStep); }, [select, offset]);
  const next = React.useCallback(() => { select(offset + systemStep); }, [select, offset]);
  const previousLabel = `Previous ${axis}`;
  const nextLabel = `Next ${axis}`;
  return <div className="draft-matrix-axis" data-axis={axis}>
    <button type="button" className="icon-button" data-direction="previous" disabled={offset === 0}
      aria-label={previousLabel} title={previousLabel} onClick={previous}><Icon name="chevron" /></button>
    <output>{`${axisLabels[axis]} ${offset + systemStep}–${offset + size} of ${total}`}</output>
    <button type="button" className="icon-button" data-direction="next" disabled={offset + size >= total}
      aria-label={nextLabel} title={nextLabel} onClick={next}><Icon name="chevron" /></button>
  </div>;
};

export { DraftMatrixAxis };
