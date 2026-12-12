import type { ArtboardProps, Drag } from "./artboard-geometry";
import type { CaptureNode, Point, Rect, Size } from "#framebook/core/model";
import { isVisible, nodeRect, previewFrame, selectedNode } from "./artboard-geometry";
import type React from "react";
import { Stroke } from "./stroke";
import { composition } from "#framebook/core/edit";

interface Picture {
  readonly board: ArtboardProps;
  readonly hover: string | null;
  readonly preview: Drag | null;
}

const layerStyle = (offset: Point, size: Size): React.CSSProperties => ({
  height: size.height, left: offset.x, position: "absolute", top: offset.y, width: size.width,
});

const outlineStyle = (rect: Rect, zoom: number): React.CSSProperties => {
  const border = 1.5;
  return { borderWidth: border / zoom, height: rect.height, left: rect.x, top: rect.y, width: rect.width };
};

const ink = (strokes: readonly (readonly Point[])[], preview: Drag | null): readonly (readonly Point[])[] => {
  if (preview?.points) { return [...strokes, preview.points]; }
  return strokes;
};

const ArtboardImage = ({ board, hover, preview }: Picture): React.ReactElement => {
  const { frame, original, zoom, outlines, pen } = board;
  const { width, height } = frame.manifest.size;
  const moved = previewFrame(frame, preview);
  const pixels = composition(moved, original);
  const strokes = ink(pixels.strokes, preview);
  const box = (node: CaptureNode, kind: string): React.ReactElement => {
    const rect = nodeRect(moved, node, original);
    return <div key={`${kind}.${node.id}`} className={`outline ${kind}`} style={outlineStyle(rect, zoom)} />;
  };
  const selected = selectedNode(board);
  const hovered = frame.manifest.nodes.find(node => !pen && node.id === hover);
  return <>
    <img className="pixel-base" src={pixels.base} alt="" draggable={false} />
    {pixels.layers.map((layer: { readonly image: string; readonly offset: Point; readonly size: Size }, index) =>
      // oxlint-disable-next-line react/no-array-index-key -- The stateless image slots follow paint order, and layers can share an image.
      <img key={index} src={layer.image} draggable={false} alt="" style={layerStyle(layer.offset, layer.size)} />)}
    {strokes.length > 0 && <svg className="ink" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {/* oxlint-disable-next-line react/no-array-index-key -- Strokes are an ordered list of points without identifiers. */}
      {strokes.map((points, index) => <Stroke key={index} points={points} />)}
    </svg>}
    {outlines && frame.manifest.nodes.filter(node => isVisible(board, node)).map(node => box(node, "all"))}
    {hovered && selected?.id !== hovered.id && isVisible(board, hovered) && box(hovered, "hover")}
    {selected && isVisible(board, selected) && box(selected, "chosen")}
  </>;
};

export { ArtboardImage };
