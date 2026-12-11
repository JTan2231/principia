import React from "react";

const pixelsPerLine = 16;
const pixelsPerRowStep = 48;
const wheelPauseMilliseconds = 150;

type MatrixWheelEvent = Readonly<Pick<WheelEvent,
  "altKey" | "cancelable" | "composedPath" | "ctrlKey" | "defaultPrevented" | "deltaMode" | "deltaX" | "deltaY" |
  "metaKey" | "preventDefault" | "shiftKey" | "timeStamp">> & {
  readonly currentTarget: Readonly<EventTarget> | null;
};

const wheelPixels = (delta: number, mode: number, pageHeight: number): number => {
  if (mode === WheelEvent.DOM_DELTA_LINE) { return delta * pixelsPerLine; }
  if (mode === WheelEvent.DOM_DELTA_PAGE) { return delta * pageHeight; }
  return delta;
};

const canScrollVertically = (target: Readonly<EventTarget>, delta: number): boolean => {
  if (!(target instanceof Element)) { return false; }
  const { clientHeight, scrollHeight, scrollTop } = target;
  const scrollRange = scrollHeight - clientHeight;
  if (scrollRange <= 0 || (delta < 0 && scrollTop <= 0) || (delta > 0 && Math.ceil(scrollTop) >= scrollRange)) { return false; }
  const { overflowY } = globalThis.getComputedStyle(target);
  return overflowY === "auto" || overflowY === "scroll";
};

const canScrollInsideTable = (event: MatrixWheelEvent, delta: number): boolean => {
  for (const element of event.composedPath()) {
    if (element === event.currentTarget) { break; }
    if (canScrollVertically(element, delta)) { return true; }
  }
  return false;
};

const accumulateDelta = (pending: number, delta: number, elapsed: number): number => {
  if (elapsed > wheelPauseMilliseconds || Math.sign(pending) !== Math.sign(delta)) { return delta; }
  return pending + delta;
};

const useDraftMatrixWheel = (rowOffset: number, lastOffset: number, select: (offset: number) => void):
  React.RefObject<HTMLTableElement | null> => {
  const tableRef = React.useRef<HTMLTableElement>(null);
  // Track the requested row between wheel events that arrive before a render.
  const offset = React.useRef(rowOffset);
  React.useLayoutEffect(() => { offset.current = rowOffset; }, [rowOffset]);

  React.useLayoutEffect(() => {
    const table = tableRef.current;
    let pendingDelta = 0;
    let lastWheelAt = 0;
    const moveToRow = (next: number): void => {
      pendingDelta = 0;
      offset.current = next;
      select(next);
    };
    const onWheel = (event: MatrixWheelEvent): void => {
      const { deltaMode, deltaX, deltaY, timeStamp } = event;
      const next = Math.min(offset.current, lastOffset) + Math.sign(deltaY);
      if (!table || !event.cancelable || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          Math.abs(deltaY) <= Math.abs(deltaX) || next < 0 || next > lastOffset || canScrollInsideTable(event, deltaY)) {
        pendingDelta = 0;
        return;
      }

      event.preventDefault();
      pendingDelta = accumulateDelta(pendingDelta, wheelPixels(deltaY, deltaMode, table.clientHeight), timeStamp - lastWheelAt);
      lastWheelAt = timeStamp;
      if (Math.abs(pendingDelta) >= pixelsPerRowStep) { moveToRow(next); }
    };

    if (lastOffset > 0) { table?.addEventListener("wheel", onWheel, { passive: false }); }
    return (): void => { table?.removeEventListener("wheel", onWheel); };
  }, [lastOffset, select]);
  return tableRef;
};

export { useDraftMatrixWheel };
