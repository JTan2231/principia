import type { Lifetime } from "./use-async-request";
import React from "react";
import { labels } from "./labels";
import { renderDiagram } from "./observation-diagram";
import { useAsyncRequest } from "./use-async-request";

const LayerDiagram = ({ source, layer, systems }: {
  readonly source: string;
  readonly layer: string;
  readonly systems: readonly string[];
}): React.ReactNode => {
  const [url, setUrl] = React.useState<string | false>("");
  const failed = React.useCallback(() => { setUrl(false); }, []);
  const draw = React.useCallback(async (signal: Lifetime) => {
    try {
      const image = await renderDiagram(source, signal);
      if (!signal.aborted) { setUrl(image); }
    } catch {
      if (!signal.aborted) { failed(); }
    }
  }, [source, failed]);
  useAsyncRequest(url === "", draw);

  const names = `${labels.systems}: ${systems.join(", ")}`;
  if (url === false) {
    return <output className="ashtray-empty">{labels.diagramUnavailable} {names}</output>;
  }
  if (url === "") { return <output className="ashtray-empty">{labels.drawingDiagram}</output>; }
  return <div className="observation-diagram">
    <img src={url} alt={`${labels.connectionsBySystem}${layer}. ${names}`} onError={failed} />
  </div>;
};

export { LayerDiagram };
