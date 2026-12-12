import type { ArtboardProps } from "./artboard-geometry";
import { ArtboardSurface } from "./artboard-surface";
import type { Drop } from "./frame-header";
import { FrameHeader } from "./frame-header";
import React from "react";

const cardClass = (selected: boolean, drop: Drop): string => {
  const classes = ["frame-card"];
  if (selected) { classes.push("selected"); }
  if (drop.length > 0) { classes.push(`drop-${drop}`); }
  return classes.join(" ");
};

const Artboard = (props: ArtboardProps): React.ReactElement => {
  const { frame, selected, zoom } = props;
  const { width, height } = frame.manifest.size;
  const [drop, setDrop] = React.useState<Drop>("");
  const card = React.useMemo(() => ({ width: width * zoom }), [width, zoom]);
  const size = React.useMemo(() => ({ height: height * zoom, width: width * zoom }), [height, width, zoom]);
  return <article className={cardClass(selected, drop)} data-frame={frame.id} style={card}>
    <FrameHeader board={props} setDrop={setDrop} />
    <div className="surface-size" style={size}>
      <ArtboardSurface board={props} />
    </div>
  </article>;
};

export { Artboard };
export type { ArtboardProps } from "./artboard-geometry";
