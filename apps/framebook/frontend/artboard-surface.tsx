import { hit, selectedNode } from "./artboard-geometry";
import { location, useArtboardPointer } from "./use-artboard-pointer";
import { ArtboardImage } from "./artboard-image";
import type { ArtboardProps } from "./artboard-geometry";
import type { Point } from "#framebook/core/model";
import React from "react";
import { absent } from "./workspace";
import { editable } from "#framebook/core/edit";

const unit = 1;
const largeStep = 10;
const arrows = new Map<string, Point>([
  ["ArrowLeft", { x: -unit, y: 0 }],
  ["ArrowRight", { x: unit, y: 0 }],
  ["ArrowUp", { x: 0, y: -unit }],
  ["ArrowDown", { x: 0, y: unit }],
]);

const nudge = (event: React.KeyboardEvent<HTMLDivElement>, board: ArtboardProps): void => {
  const delta = arrows.get(event.key);
  const selected = selectedNode(board);
  if (!delta || board.original || !selected || !editable(board.frame, selected)) { return; }
  event.preventDefault();
  let step = unit;
  if (event.shiftKey) { step = largeStep; }
  board.move(selected.id, { x: delta.x * step, y: delta.y * step });
};

const surfaceClass = ({ pen, original }: ArtboardProps): string => {
  if (pen && !original) { return "surface pen"; }
  return "surface";
};

const ArtboardSurface = ({ board }: { readonly board: ArtboardProps }): React.ReactElement => {
  const { frame, zoom, select, context } = board;
  const { width, height } = frame.manifest.size;
  const { cancel, end, hover, leave, preview, start, update } = useArtboardPointer(board);
  const style = React.useMemo(() => ({ height, transform: `scale(${zoom})`, width }), [height, width, zoom]);
  const onContextMenu = React.useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const node = hit(board, location(event, zoom));
    select(node?.id ?? absent);
    context(event.clientX, event.clientY, node);
  }, [board, context, select, zoom]);
  const onKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      cancel();
      select(absent);
    } else { nudge(event, board); }
  }, [board, cancel, select]);
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions -- The drawing surface accepts pointer input and arrow keys for moving selected items.
  return <div className={surfaceClass(board)} role="application" tabIndex={0}
    aria-label={`Framebook frame, ${frame.name}`} style={style}
    onPointerDown={start} onPointerMove={update} onPointerUp={end} onPointerLeave={leave}
    onPointerCancel={cancel} onLostPointerCapture={cancel} onContextMenu={onContextMenu} onKeyDown={onKeyDown}>
    <ArtboardImage board={board} hover={hover} preview={preview} />
  </div>;
};

export { ArtboardSurface };
