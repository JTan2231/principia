import type { Editor } from "./workspace";
import type { MenuSpec } from "./controls";
import type { Menus } from "./menus";
import React from "react";

interface View {
  readonly scroll: React.RefObject<HTMLDivElement | null>;
  readonly zoom: number;
  readonly bounds: boolean;
  readonly pen: boolean;
  readonly togglePen: () => void;
  readonly toggleBounds: () => void;
  readonly toggleOriginal: () => void;
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly fit: () => void;
  readonly fitNext: () => void;
}

const defaultZoom = 0.85;
const minZoom = 0.25;
const maxZoom = 3;
const zoomStep = 0.1;
const maxFit = 2;
const horizontalMargin = 80;
const verticalMargin = 96;

const useFit = (editor: Editor, setZoom: (zoom: number) => void): Pick<View, "scroll" | "fit" | "fitNext"> => {
  const scroll = React.useRef<HTMLDivElement>(null);
  const needsFit = React.useRef(true);
  const fit = (): void => {
    const element = scroll.current;
    if (!element || !editor.frame) { return; }
    const { width, height } = editor.frame.manifest.size;
    setZoom(Math.max(minZoom, Math.min(maxFit,
      (element.clientWidth - horizontalMargin) / width, (element.clientHeight - verticalMargin) / height)));
  };
  const fitOnce = React.useEffectEvent((): void => {
    if (editor.frame && needsFit.current) {
      needsFit.current = false;
      fit();
    }
  });
  const reveal = React.useEffectEvent((): void => {
    scroll.current?.querySelector<HTMLElement>(`[data-frame="${editor.current().frameID}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  const order = editor.frames.map(frame => frame.id).join(",");
  React.useLayoutEffect(() => {
    if (order === "") { needsFit.current = true; }
    else { fitOnce(); }
    const id = requestAnimationFrame(reveal);
    return (): void => { cancelAnimationFrame(id); };
  }, [order]);
  return { fit, fitNext: (): void => { needsFit.current = true; }, scroll };
};

const useView = (editor: Editor): View => {
  const [zoom, setZoom] = React.useState(defaultZoom);
  const [bounds, setBounds] = React.useState(false);
  const [pen, setPen] = React.useState(false);
  const fit = useFit(editor, setZoom);
  return {
    ...fit,
    bounds,
    pen,
    toggleBounds: (): void => { setBounds(!bounds); },
    toggleOriginal: (): void => { editor.setOriginal(!editor.original); },
    togglePen: (): void => { setPen(!pen); },
    zoom,
    zoomIn: (): void => { setZoom(value => Math.min(maxZoom, value + zoomStep)); },
    zoomOut: (): void => { setZoom(value => Math.max(minZoom, value - zoomStep)); },
  };
};

interface CanvasProps {
  readonly editor: Editor;
  readonly menus: Menus;
  readonly view: View;
  readonly show: (menu: MenuSpec) => void;
}

export { maxZoom, minZoom, useView };
export type { CanvasProps };
