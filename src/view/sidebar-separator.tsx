import React from "react";

interface SidebarResize {
  readonly orientation: "vertical" | "horizontal";
  readonly min: number;
  readonly max: number;
  readonly size: number;
  readonly onResize: (size: number) => void;
}

type Edge = "right" | "left" | "top";

interface SidebarSeparatorProps {
  readonly resize: SidebarResize;
  readonly pane: React.RefObject<HTMLElement | null>;
  readonly paneId: string;
  readonly label: string;
  readonly edge: Edge;
}

interface Drag {
  readonly axis: Axis;
  readonly element: HTMLDivElement;
  readonly pointerId: number;
  readonly sign: number;
  readonly startPosition: number;
  readonly startSize: number;
}

type SeparatorPointerEvent = React.MouseEvent<HTMLDivElement> &
  Readonly<Pick<React.PointerEvent<HTMLDivElement>, "isPrimary" | "pointerId">>;

const keyboardStep = 16;
const tabStop = 0;

const axes = {
  horizontal: { coordinate: "clientY", dimension: "height" },
  vertical: { coordinate: "clientX", dimension: "width" },
} as const;
type Axis = typeof axes[keyof typeof axes];

const directions = {
  left: { grow: "ArrowLeft", shrink: "ArrowRight", sign: -1 },
  right: { grow: "ArrowRight", shrink: "ArrowLeft", sign: 1 },
  top: { grow: "ArrowUp", shrink: "ArrowDown", sign: -1 },
};

const keyedSize = (key: string, edge: Edge, { min, max, size }: SidebarResize): number | false => {
  const { grow, shrink } = directions[edge];
  if (key === grow) { return size + keyboardStep; }
  if (key === shrink) { return size - keyboardStep; }
  if (key === "Home") { return min; }
  if (key === "End") { return max; }
  return false;
};

const useSeparatorDrag = ({ pane, axis, sign, canResize, applySize }: {
  readonly pane: SidebarSeparatorProps["pane"];
  readonly axis: Axis;
  readonly sign: number;
  readonly canResize: boolean;
  readonly applySize: SidebarResize["onResize"];
}): {
  readonly startDrag: (event: SeparatorPointerEvent) => void;
  readonly moveDrag: (event: SeparatorPointerEvent) => void;
  readonly endDrag: (event: SeparatorPointerEvent) => void;
} => {
  const drag = React.useRef<Drag | false>(false);
  const stopDrag = React.useCallback((pointerId: number) => {
    const active = drag.current;
    if (active === false || active.pointerId !== pointerId) { return; }
    drag.current = false;
    if (active.element.hasPointerCapture(pointerId)) {
      active.element.releasePointerCapture(pointerId);
    }
  }, []);
  React.useLayoutEffect(() => (): void => {
    const active = drag.current;
    if (active !== false && active.axis === axis && active.sign === sign) { stopDrag(active.pointerId); }
  }, [axis, sign, stopDrag]);
  const startDrag = React.useCallback((event: SeparatorPointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || drag.current !== false || !pane.current || !canResize) { return; }
    const element = event.currentTarget;
    event.preventDefault();
    element.focus({ preventScroll: true });
    element.setPointerCapture(event.pointerId);
    drag.current = {
      axis, element,
      pointerId: event.pointerId,
      sign,
      startPosition: event[axis.coordinate],
      startSize: pane.current.getBoundingClientRect()[axis.dimension],
    };
  }, [axis, canResize, pane, sign]);
  const moveDrag = React.useCallback((event: SeparatorPointerEvent) => {
    const active = drag.current;
    if (active === false || active.pointerId !== event.pointerId) { return; }
    const delta = event[axis.coordinate] - active.startPosition;
    applySize(active.startSize + sign * delta);
  }, [applySize, axis, sign]);
  const endDrag = React.useCallback((event: SeparatorPointerEvent) => { stopDrag(event.pointerId); }, [stopDrag]);
  return { endDrag, moveDrag, startDrag };
};

const SidebarSeparator = ({ resize, pane, paneId, label, edge }: SidebarSeparatorProps): React.ReactNode => {
  const { orientation, min, max, size, onResize } = resize;
  const canResize = min < max;
  const requestedSize = React.useRef(size);
  React.useLayoutEffect(() => { requestedSize.current = size; }, [size]);
  const applySize = React.useCallback((requested: number) => {
    const next = Math.min(max, Math.max(min, Math.round(requested)));
    if (canResize && next !== requestedSize.current) {
      requestedSize.current = next;
      onResize(next);
    }
  }, [canResize, max, min, onResize]);
  const { startDrag, moveDrag, endDrag } = useSeparatorDrag({
    applySize, axis: axes[orientation], canResize, pane, sign: directions[edge].sign,
  });

  const resizeWithKeys = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) { return; }
    const next = keyedSize(event.key, edge, resize);
    if (next === false) { return; }
    event.preventDefault();
    applySize(next);
  }, [applySize, edge, resize]);

  // A focusable separator is an interactive window splitter in WAI-ARIA.
  // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/prefer-tag-over-role
  return <div className={`sidebar-separator sidebar-separator-${edge}`} role="separator" tabIndex={tabStop}
    aria-label={label} aria-controls={paneId} aria-orientation={orientation} aria-valuemin={min} aria-valuemax={max}
    aria-valuenow={size} aria-valuetext={`${Math.round(size)} pixels`} onKeyDown={resizeWithKeys} onPointerDown={startDrag}
    onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag} />;
};

export { SidebarSeparator, type SidebarResize };
