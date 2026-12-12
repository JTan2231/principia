import { useRef, useState } from "react";
import type { MouseEvent, PointerEvent, ReactElement } from "react";
import { bounds, composition, editable, visible } from "../core/edit";
import type { CaptureNode, Frame, Point, Rect } from "../core/model";
import { CommitField, Icon } from "./controls";

type Drag = { start: Point; id?: string; points?: Point[]; delta: Point };
export interface ArtboardProps {
  frame: Frame;
  index: number;
  zoom: number;
  selected: boolean;
  selectedID: string | null;
  pen: boolean;
  original: boolean;
  outlines: boolean;
  select: (id?: string | null) => void;
  rename: (name: string) => void;
  move: (id: string, delta: Point) => void;
  draw: (points: Point[]) => void;
  reorder: (id: string, after: boolean) => void;
  actions: (x: number, y: number) => void;
  context: (x: number, y: number, node?: CaptureNode) => void;
}

function within(rect: Rect, p: Point): boolean {
  return p.x >= rect.x && p.y >= rect.y && p.x <= rect.x + rect.width && p.y <= rect.y + rect.height;
}

function Stroke({ points }: { points: Point[] }): ReactElement | null {
  const first = points[0];
  if (!first) return null;
  if (points.every((p) => p.x === first.x && p.y === first.y))
    return <circle cx={first.x} cy={first.y} r={2} fill="red" />;
  return (
    <polyline
      points={points.map((p) => p.x + "," + p.y).join(" ")}
      fill="none"
      stroke="red"
      strokeWidth={4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

export function Artboard(props: ArtboardProps): ReactElement {
  const { frame, zoom, original, selected, outlines } = props;
  const { width, height } = frame.manifest.size;
  const surface = useRef<HTMLDivElement>(null);
  const current = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Drag | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [drop, setDrop] = useState<"before" | "after" | null>(null);
  const { nodes } = frame.manifest;
  const nodeById = (id: string | null): CaptureNode | undefined => nodes.find((n) => n.id === id);
  const nodeAt = (node: CaptureNode): Rect => (original ? node.frame : bounds(frame, node));
  const isVisible = (node: CaptureNode): boolean => (original ? !node.sourceID : visible(frame, node));
  function hit(p: Point): CaptureNode | undefined {
    const stack = new Map(frame.edits.layers.map((layer, i) => [layer.id, i]));
    return nodes
      .filter((n) => isVisible(n) && within(nodeAt(n), p))
      .sort((a, b) => {
        const rank = (stack.get(b.layerID ?? "") ?? -1) - (stack.get(a.layerID ?? "") ?? -1);
        return rank || a.frame.width * a.frame.height - b.frame.width * b.frame.height;
      })[0];
  }
  function point(e: MouseEvent<HTMLDivElement>): Point {
    const box = surface.current!.getBoundingClientRect();
    return { x: (e.clientX - box.left) / zoom, y: (e.clientY - box.top) / zoom };
  }
  function update(e: PointerEvent<HTMLDivElement>): void {
    const p = point(e);
    const drag = current.current;
    if (!drag) {
      setHover(hit(p)?.id ?? null);
      return;
    }
    if (drag.points) {
      const last = drag.points[drag.points.length - 1];
      if (last.x !== p.x || last.y !== p.y) drag.points.push(p);
    } else {
      drag.delta = { x: p.x - drag.start.x, y: p.y - drag.start.y };
      if (e.shiftKey) {
        if (Math.abs(drag.delta.x) > Math.abs(drag.delta.y)) drag.delta.y = 0;
        else drag.delta.x = 0;
      }
    }
    setPreview({ ...drag });
  }
  function cancel(): void {
    current.current = null;
    setPreview(null);
  }
  function start(e: PointerEvent<HTMLDivElement>): void {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    surface.current?.focus({ preventScroll: true });
    surface.current?.setPointerCapture(e.pointerId);
    const p = point(e);
    const selectedNode = selected ? nodeById(props.selectedID) : undefined;
    const keep =
      selectedNode &&
      editable(frame, selectedNode) &&
      isVisible(selectedNode) &&
      within(nodeAt(selectedNode), p);
    const target = keep ? selectedNode : hit(p);
    const drawing = props.pen && !original;
    const drag: Drag = {
      start: p,
      delta: { x: 0, y: 0 },
      points: drawing ? [p] : undefined,
      id: !drawing && !original && target && editable(frame, target) ? target.id : undefined,
    };
    current.current = drag;
    props.select(drawing ? null : (target?.id ?? null));
    setPreview({ ...drag });
  }
  function end(e: PointerEvent<HTMLDivElement>): void {
    if (!current.current || !e.isPrimary) return;
    update(e);
    const drag = current.current;
    if (drag.points) props.draw(drag.points);
    else if (Math.abs(drag.delta.x) < 1 && Math.abs(drag.delta.y) < 1)
      props.select(hit(drag.start)?.id ?? null);
    else if (drag.id) props.move(drag.id, drag.delta);
    cancel();
  }

  const moved =
    preview?.id && (preview.delta.x || preview.delta.y)
      ? {
          ...frame,
          edits: {
            ...frame.edits,
            layers: frame.edits.layers.map((l) =>
              l.id === preview.id
                ? { ...l, offsetX: l.offsetX + preview.delta.x, offsetY: l.offsetY + preview.delta.y }
                : l,
            ),
          },
        }
      : frame;
  const pixels = composition(moved, original);
  const strokes = [...pixels.strokes, ...(preview?.points ? [preview.points] : [])];
  function box(node: CaptureNode, kind: string): ReactElement {
    const r = original ? node.frame : bounds(moved, node);
    return (
      <div
        key={kind + "." + node.id}
        className={"outline " + kind}
        style={{ left: r.x, top: r.y, width: r.width, height: r.height, borderWidth: 1.5 / zoom }}
      />
    );
  }
  const sel = selected ? nodeById(props.selectedID) : undefined;
  const hovered = !props.pen ? nodeById(hover) : undefined;
  return (
    <article
      className={"frame-card" + (selected ? " selected" : "") + (drop ? " drop-" + drop : "")}
      data-frame={frame.id}
      style={{ width: width * zoom }}
    >
      <header
        className="frame-head"
        onClick={() => props.select()}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("application/x-framebook-frame")) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          setDrop(e.clientX - r.left > r.width / 2 ? "after" : "before");
        }}
        onDragLeave={() => setDrop(null)}
        onDrop={(e) => {
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const id = e.dataTransfer.getData("application/x-framebook-frame");
          if (id && id !== frame.id) props.reorder(id, e.clientX - r.left > r.width / 2);
          setDrop(null);
        }}
      >
        <span
          draggable
          className="grip"
          title="Drag to reorder frame"
          onDragStart={(e) => {
            e.dataTransfer.setData("application/x-framebook-frame", frame.id);
            e.dataTransfer.effectAllowed = "move";
          }}
        >
          <Icon name="grip" size={14} />
        </span>
        <button className="ordinal" title={"Select frame " + (props.index + 1)}>
          {props.index + 1}
        </button>
        <CommitField
          value={frame.name}
          label={"Frame " + (props.index + 1) + " name"}
          onFocus={() => props.select()}
          onCommit={props.rename}
        />
        <button
          aria-label={"Actions for " + frame.name}
          className="icon-button"
          onClick={(e) => {
            e.stopPropagation();
            props.select();
            const r = e.currentTarget.getBoundingClientRect();
            props.actions(r.left, r.bottom + 4);
          }}
        >
          <Icon name="more" />
        </button>
      </header>
      <div className="surface-size" style={{ width: width * zoom, height: height * zoom }}>
        <div
          className={"surface" + (props.pen && !original ? " pen" : "")}
          ref={surface}
          tabIndex={0}
          aria-label={"Framebook frame, " + frame.name}
          style={{ width, height, transform: "scale(" + zoom + ")" }}
          onPointerDown={start}
          onPointerMove={update}
          onPointerUp={end}
          onPointerLeave={() => setHover(null)}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onContextMenu={(e) => {
            e.preventDefault();
            const n = hit(point(e));
            props.select(n?.id ?? null);
            props.context(e.clientX, e.clientY, n);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              cancel();
              props.select(null);
            }
            const delta = (
              { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<
                string,
                number[]
              >
            )[e.key];
            if (delta && !original && sel && editable(frame, sel)) {
              e.preventDefault();
              const step = e.shiftKey ? 10 : 1;
              props.move(sel.id, { x: delta[0] * step, y: delta[1] * step });
            }
          }}
        >
          <img className="pixel-base" src={pixels.base} alt="" draggable={false} />
          {pixels.layers.map((l, i) => (
            <img
              key={i}
              src={l.image}
              draggable={false}
              alt=""
              style={{
                position: "absolute",
                left: l.offset.x,
                top: l.offset.y,
                width: l.size.width,
                height: l.size.height,
              }}
            />
          ))}
          {strokes.length > 0 && (
            <svg className="ink" width={width} height={height} viewBox={"0 0 " + width + " " + height}>
              {strokes.map((s, i) => (
                <Stroke key={i} points={s} />
              ))}
            </svg>
          )}
          {outlines && nodes.filter(isVisible).map((n) => box(n, "all"))}
          {hovered && sel?.id !== hovered.id && isVisible(hovered) && box(hovered, "hover")}
          {sel && isVisible(sel) && box(sel, "chosen")}
        </div>
      </div>
    </article>
  );
}
