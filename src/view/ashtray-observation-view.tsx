import type { AshtrayObservation } from "./snapshots";
import { LayerDiagram } from "./layer-diagram";
import { Markdown } from "./markdown";
import { PanelTabs } from "./panel-tabs";
import React from "react";
import { labels } from "./labels";
import { observationDiagram } from "./observation-diagram";
import { useRecordScroll } from "./use-record-scroll";

const pairLabel = (first: string, second: string): string => {
  if (first === second) { return `Within ${first}`; }
  return `${first} — ${second}`;
};

const AshtrayObservationView = ({ observation, openLink }: {
  readonly observation: AshtrayObservation;
  readonly openLink: (url: string) => void;
}): React.ReactNode => {
  const titleId = React.useId();
  const record = useRecordScroll();
  const [selectedLayer, setSelectedLayer] = React.useState<string>();
  const options = React.useMemo(() => observation.layers.toSorted().map(name => ({ label: name, value: name } as const)), [observation.layers]);
  const systems = React.useMemo(() => observation.systems.toSorted(), [observation.systems]);
  const layer = options.find(option => option.value === selectedLayer)?.value ??
    options.find(option => observation.connections.some(connection => connection.layer === option.value))?.value ?? options.at(0)?.value ?? "";
  const entries = React.useMemo(() => observation.connections.filter(connection => connection.layer === layer)
    .toSorted((left, right) => left.id - right.id), [layer, observation.connections]);
  const source = React.useMemo(() => observationDiagram(systems, entries), [systems, entries]);

  const descriptions = entries.map(({ id, pair: [first, second], description }) => <div key={id}>
    <dt><span>{`c${id}`}</span>{pairLabel(first, second)}</dt>
    <dd><Markdown text={description} openLink={openLink} /></dd>
  </div>);

  return <section ref={record} className="ashtray-draft ashtray-observation" aria-labelledby={titleId}>
    <header className="ashtray-draft-heading">
      <h1 id={titleId}>{observation.name}</h1>
      <p>{labels.savedToAshtray}</p>
    </header>
    <PanelTabs label="Layers" variant="layer" options={options}
      value={layer} onSelect={setSelectedLayer} focusPanel>
      {systems.length === 0 && <p className="ashtray-empty">{labels.noSystemsInThisObservation}</p>}
      {systems.length > 0 && entries.length === 0 && <p className="ashtray-empty">{labels.noConnections}</p>}
      {systems.length > 0 && <LayerDiagram key={source} source={source} layer={layer} systems={systems} />}
      {entries.length > 0 && <dl className="observation-connections" aria-label={`${labels.connectionsBySystem}${layer}`}>
        {descriptions}
      </dl>}
    </PanelTabs>
  </section>;
};

export { AshtrayObservationView };
