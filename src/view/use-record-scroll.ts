import { useLayoutEffect, useRef } from "react";
import type React from "react";

const regions = [
  ".panel-tabs", "[role=tabpanel]:not([hidden])", ".draft-matrix-cell", ".draft-slide-scroll",
  ".ashtray-connection-comment", ".draft-ci", ".ci-report-body",
].join(",");

interface Position {
  readonly element: HTMLElement;
  readonly left: number;
  readonly top: number;
  readonly run?: { readonly details: Element; readonly offset: number };
}

const visibleRun = (pane: Readonly<Pick<HTMLElement, "querySelectorAll" | "getBoundingClientRect">>): Pick<Position, "run"> => {
  const { top } = pane.getBoundingClientRect();
  for (const details of pane.querySelectorAll(":scope > details")) {
    const bounds = details.getBoundingClientRect();
    if (bounds.top <= top && bounds.bottom > top) { return { run: { details, offset: bounds.top - top } }; }
  }
  return {};
};

const restorePositions = (root: Readonly<Pick<HTMLElement, "contains">> | null, positions: React.RefObject<Position[]>): void => {
  for (const { element, left, top, run } of positions.current) {
    let scroll = top;
    if (run && element.contains(run.details)) {
      scroll = element.scrollTop + run.details.getBoundingClientRect().top - element.getBoundingClientRect().top - run.offset;
    }
    if (root?.contains(element) === true) { element.scrollTo(left, scroll); }
  }
};

// Activity disconnects layout effects before it hides the page.
// Read the offsets while the nested panes still have their visible sizes.
const useRecordScroll = (): React.RefObject<HTMLElement | null> => {
  const record = useRef<HTMLElement>(null);
  const positions = useRef<Position[]>([]);
  const stageTop = useRef(0);
  useLayoutEffect(() => {
    const root = record.current;
    const stage = root?.parentElement;
    if (stage) { stage.scrollTop = stageTop.current; }
    restorePositions(root, positions);
    positions.current = [];
    return (): void => {
      if (!root) { return; }
      stageTop.current = stage?.scrollTop ?? 0;
      for (const element of [root, ...root.querySelectorAll<HTMLElement>(regions)]) {
        const position = { element, left: element.scrollLeft, top: element.scrollTop };
        if (element.classList.contains("draft-ci")) {
          positions.current.push({ ...position, ...visibleRun(element) });
        } else { positions.current.push(position); }
      }
    };
  }, []);
  return record;
};

export { useRecordScroll };
