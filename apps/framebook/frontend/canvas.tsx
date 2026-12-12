import { Board } from "./board";
import type { CanvasProps } from "./view";
import { CanvasTools } from "./canvas-tools";
import { Icon } from "./controls";
import React from "react";
import { Start } from "./start";
import type { StartProps } from "./start";

const canvasNote = ({ editor, view }: CanvasProps): React.ReactElement => {
  let name: "original" | "pen" | "inspect" = "inspect";
  let instruction = "Drag an item to move it · Hold Shift to constrain movement";
  if (editor.original) {
    name = "original";
    instruction = "Original capture · Editing paused";
  } else if (view.pen) {
    name = "pen";
    instruction = "Drag to draw · Click to make a dot";
  }
  if (!editor.frame) { instruction = "Canvas"; }
  return <div className="canvas-note"><Icon name={name} size={13} />{instruction}</div>;
};

const Canvas = (props: CanvasProps & StartProps): React.ReactElement => {
  const { frames } = props.editor;
  const boards = frames.map((frame, index) => <Board key={frame.id} frame={frame} index={index} canvas={props} />);
  const content = <div className="canvas-scroll" ref={props.view.scroll}>
    {frames.length === 0 && <Start add={props.add} open={props.open} />}
    {frames.length > 0 && <div className="frame-strip">{boards}</div>}
  </div>;
  return <section className="canvas-panel" aria-label="Workspace canvas">
    <CanvasTools editor={props.editor} view={props.view} />
    {content}
    {canvasNote(props)}
  </section>;
};

export { Canvas };
