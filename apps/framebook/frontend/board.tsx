import type { CaptureNode, Frame, Point } from "#framebook/core/model";
import { addStroke, renameFrame } from "#framebook/core/edit";
import { Artboard } from "./Artboard";
import type { CanvasProps } from "./view";
import React from "react";
import { absent } from "./workspace";

const Board = ({ frame, index, canvas }: {
  readonly frame: Frame;
  readonly index: number;
  readonly canvas: CanvasProps;
}): React.ReactElement => {
  const { editor, menus, view, show } = canvas;
  const { id } = frame;
  const select = React.useCallback((item?: string | null): void => { editor.choose(id, item); }, [editor, id]);
  const rename = React.useCallback((name: string): void => {
    if (!name.trim() || editor.current().frames.find(other => other.id === id)?.name === name) { return; }
    editor.change(id, next => { renameFrame(next, name); });
  }, [editor, id]);
  const move = React.useCallback((item: string, delta: Point): void => {
    const layer = frame.edits.layers.find(other => other.id === item);
    if (layer) {
      editor.patchLayer(frame, item, { offsetX: layer.offsetX + delta.x, offsetY: layer.offsetY + delta.y });
    }
  }, [editor, frame]);
  const draw = React.useCallback((points: readonly Point[]): void => {
    editor.change(id, next => { addStroke(next, points); }, () => absent);
  }, [editor, id]);
  const reorder = React.useCallback((source: string, after: boolean): void => { editor.move(source, id, after); }, [editor, id]);
  const actions = React.useCallback((x: number, y: number): void => {
    show({ items: menus.frameActions(frame), label: "Frame actions", x, y });
  }, [frame, menus, show]);
  const context = React.useCallback((x: number, y: number, node?: CaptureNode): void => {
    show({ items: menus.nodeActions(frame, node), label: "Item actions", x, y });
  }, [frame, menus, show]);
  return <Artboard frame={frame} index={index} zoom={view.zoom} selected={id === editor.frameID}
    selectedID={editor.itemID} pen={view.pen && !editor.original} original={editor.original && id === editor.frameID}
    outlines={view.bounds} select={select} rename={rename} move={move} draw={draw} reorder={reorder}
    actions={actions} context={context} />;
};

export { Board };
