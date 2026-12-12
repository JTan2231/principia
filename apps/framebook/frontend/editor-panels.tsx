import type { CaptureNode, LayerState } from "#framebook/core/model";
import { Inspector, ItemList } from "./Panels";
import { commentFrame, reorderItem, setDrawingVisible } from "#framebook/core/edit";
import { Canvas } from "./canvas";
import type { CanvasProps } from "./view";
import type { Clipboard } from "./clipboard";
import type { Files } from "./files";
import React from "react";

interface Panels extends CanvasProps {
  readonly files: Files;
  readonly clipboard: Clipboard;
}

const useItems = ({ editor, menus, show }: Panels): React.ReactElement => {
  const { frame, item, original, query, setQuery } = editor;
  const select = React.useCallback((id: string): void => { if (frame) { editor.choose(frame.id, id); } }, [editor, frame]);
  const toggle = React.useCallback((id: string): void => {
    const layer = frame?.edits.layers.find(candidate => candidate.id === id);
    if (frame && layer) { editor.patchLayer(frame, id, { visible: !layer.visible }); }
  }, [editor, frame]);
  const toggleDrawing = React.useCallback((): void => {
    if (frame) {
      editor.change(frame.id, next => {
        if (next.edits.drawing) { setDrawingVisible(next, !next.edits.drawing.visible); }
      });
    }
  }, [editor, frame]);
  const context = React.useCallback((x: number, y: number, node: CaptureNode): void => {
    if (frame) { show({ items: menus.nodeActions(frame, node), label: "Item actions", x, y }); }
  }, [frame, menus, show]);
  return <ItemList frame={frame} selected={item} original={original} query={query} setQuery={setQuery}
    select={select} toggle={toggle} toggleDrawing={toggleDrawing} context={context} />;
};

const useInspector = ({ editor, clipboard }: Panels): React.ReactElement => {
  const { frame, item, original } = editor;
  const comments = React.useCallback((text: string): void => {
    if (frame) { editor.change(frame.id, next => { commentFrame(next, text); }); }
  }, [editor, frame]);
  const layerChange = React.useCallback((id: string, changes: Readonly<Partial<LayerState>>): void => {
    if (frame) { editor.patchLayer(frame, id, changes); }
  }, [editor, frame]);
  const reorder = React.useCallback((forward: boolean): void => {
    if (frame && item) { editor.change(frame.id, next => { reorderItem(next, item.id, forward); }); }
  }, [editor, frame, item]);
  const copy = React.useCallback((): void => { if (frame && item) { clipboard.copy(frame, item); } }, [clipboard, frame, item]);
  const paste = React.useCallback((): void => { if (frame) { clipboard.paste(frame); } }, [clipboard, frame]);
  const select = React.useCallback((id: string): void => { if (frame) { editor.choose(frame.id, id); } }, [editor, frame]);
  return <Inspector frame={frame} selected={item} original={original} comments={comments}
    layerChange={layerChange} reorder={reorder} copy={copy} paste={paste}
    canPaste={Boolean(frame) && !original && clipboard.canReadItem} select={select} />;
};

const EditorPanels = (props: Panels): React.ReactElement =>
  <div className="workspace">
    {useItems(props)}
    <Canvas editor={props.editor} menus={props.menus} view={props.view} show={props.show}
      add={props.files.add} open={props.files.open} />
    {useInspector(props)}
  </div>;

export { EditorPanels };
