import { maxZoom, minZoom } from "./view";
import type { CanvasProps } from "./view";
import React from "react";
import { Tool } from "./controls";

const percent = 100;

const CanvasTools = ({ editor, view }: Pick<CanvasProps, "editor" | "view">): React.ReactElement =>
  <div className="canvas-tools">
    <Tool name="pen" label="Pen" text="Pen" active={view.pen && !editor.original}
      disabled={!editor.frame || editor.original} action={view.togglePen} />
    <Tool name="bounds" label="Show all bounds" active={view.bounds} action={view.toggleBounds} />
    <Tool name="original" label="Compare original capture" text="Original" active={editor.original}
      disabled={!editor.frame} action={view.toggleOriginal} />
    <span className="spacer" />
    <Tool name="undo" label="Undo" disabled={!editor.canUndo} action={editor.undo} />
    <Tool name="redo" label="Redo" disabled={!editor.canRedo} action={editor.redo} />
    <span className="divider" />
    <Tool name="minus" label="Zoom out" disabled={view.zoom <= minZoom} action={view.zoomOut} />
    <span className="zoom-value">{`${Math.round(view.zoom * percent)}%`}</span>
    <Tool name="plus" label="Zoom in" disabled={view.zoom >= maxZoom} action={view.zoomIn} />
    <Tool name="fit" label="Fit frame" text="Fit frame" disabled={!editor.frame} action={view.fit} />
  </div>;

export { CanvasTools };
