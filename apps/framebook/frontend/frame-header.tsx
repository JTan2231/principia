import { CommitField, Icon } from "./controls";
import type { ArtboardProps } from "./artboard-geometry";
import React from "react";

type Drop = "before" | "after" | "";
interface HeaderProps {
  readonly board: ArtboardProps;
  readonly setDrop: (side: Drop) => void;
}

const frameType = "application/x-framebook-frame";
const dropAfter = (event: React.DragEvent<HTMLElement>): boolean => {
  const rect = event.currentTarget.getBoundingClientRect();
  const halves = 2;
  return event.clientX - rect.left > rect.width / halves;
};

const FrameHeader = ({ board, setDrop }: HeaderProps): React.ReactElement => {
  const { frame, index, select, rename, actions, reorder } = board;
  const first = 1;
  const choose = React.useCallback(() => { select(); }, [select]);
  const dragOver = React.useCallback((event: React.DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes(frameType)) { return; }
    event.preventDefault();
    if (dropAfter(event)) { setDrop("after"); }
    else { setDrop("before"); }
  }, [setDrop]);
  const dragLeave = React.useCallback(() => { setDrop(""); }, [setDrop]);
  const drop = React.useCallback((event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    const id = event.dataTransfer.getData(frameType);
    if (id.length > 0 && id !== frame.id) { reorder(id, dropAfter(event)); }
    setDrop("");
  }, [frame.id, reorder, setDrop]);
  const dragStart = React.useCallback((event: React.DragEvent<HTMLSpanElement>) => {
    event.dataTransfer.setData(frameType, frame.id);
    event.dataTransfer.effectAllowed = "move";
  }, [frame.id]);
  const showActions = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    select();
    const rect = event.currentTarget.getBoundingClientRect();
    const gap = 4;
    actions(rect.left, rect.bottom + gap);
  }, [actions, select]);
  return <header role="presentation" className="frame-head" onClick={choose} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop}>
    <span draggable className="grip" title="Drag to reorder frame" onDragStart={dragStart}>
      <Icon name="grip" size={14} />
    </span>
    <button type="button" className="ordinal" title={`Select frame ${index + first}`}>{index + first}</button>
    <CommitField value={frame.name} label={`Frame ${index + first} name`} onFocus={choose} onCommit={rename} />
    <button type="button" aria-label={`Actions for ${frame.name}`} className="icon-button" onClick={showActions}>
      <Icon name="more" />
    </button>
  </header>;
};

export { type Drop, FrameHeader };
