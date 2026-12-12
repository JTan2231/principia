import type { ArtboardProps, Drag } from "./artboard-geometry";
import { dragTarget, hit } from "./artboard-geometry";
import type { Point } from "#framebook/core/model";
import React from "react";
import { absent } from "./workspace";
import { editable } from "#framebook/core/edit";

interface PointerControls {
  readonly preview: Drag | null;
  readonly hover: string | null;
  readonly start: (event: React.PointerEvent<HTMLDivElement>) => void;
  readonly update: (event: React.PointerEvent<HTMLDivElement>) => void;
  readonly end: (event: React.PointerEvent<HTMLDivElement>) => void;
  readonly cancel: () => void;
  readonly leave: () => void;
}

const location = (event: React.MouseEvent<HTMLDivElement>, zoom: number): Point => {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: (event.clientX - box.left) / zoom, y: (event.clientY - box.top) / zoom };
};

const startDrag = (props: ArtboardProps, start: Point): Drag => {
  const delta = { x: 0, y: 0 };
  if (props.pen && !props.original) {
    props.select(absent);
    return { delta, points: [start], start };
  }
  const target = dragTarget(props, start);
  props.select(target?.id ?? absent);
  if (!props.original && target && editable(props.frame, target)) { return { delta, id: target.id, start }; }
  return { delta, start };
};

const dragDelta = (drag: Drag, point: Point, shift: boolean): Point => {
  const delta = { x: point.x - drag.start.x, y: point.y - drag.start.y };
  if (shift) {
    if (Math.abs(delta.x) > Math.abs(delta.y)) { delta.y = 0; }
    else { delta.x = 0; }
  }
  return delta;
};

const updateDrag = (drag: Drag, point: Point, shift: boolean): Drag => {
  if (drag.points) {
    const lastPoint = -1;
    const last = drag.points.at(lastPoint);
    if (last?.x === point.x && last.y === point.y) { return drag; }
    return { ...drag, points: [...drag.points, point] };
  }
  const delta = dragDelta(drag, point, shift);
  return { ...drag, delta };
};

const finishDrag = (props: ArtboardProps, drag: Drag): void => {
  const threshold = 1;
  if (drag.points) { props.draw(drag.points); }
  else if (Math.abs(drag.delta.x) < threshold && Math.abs(drag.delta.y) < threshold) {
    props.select(hit(props, drag.start)?.id ?? absent);
  } else if (typeof drag.id === "string") { props.move(drag.id, drag.delta); }
};

const useArtboardPointer = (props: ArtboardProps): PointerControls => {
  const current = React.useRef<Drag | null>(null);
  const [preview, setPreview] = React.useState<Drag | null>(absent);
  const [hover, setHover] = React.useState<string | null>(absent);
  const leave = React.useCallback(() => { setHover(absent); }, []);
  const cancel = React.useCallback(() => {
    current.current = absent;
    setPreview(absent);
  }, []);
  const start = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) { return; }
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    current.current = startDrag(props, location(event, props.zoom));
    setPreview(current.current);
  }, [props]);
  const update = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const point = location(event, props.zoom);
    if (current.current) {
      current.current = updateDrag(current.current, point, event.shiftKey);
      setPreview(current.current);
    } else { setHover(hit(props, point)?.id ?? absent); }
  }, [props]);
  const end = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!current.current || !event.isPrimary) { return; }
    finishDrag(props, updateDrag(current.current, location(event, props.zoom), event.shiftKey));
    cancel();
  }, [cancel, props]);
  return { cancel, end, hover, leave, preview, start, update };
};

export { location, useArtboardPointer };
