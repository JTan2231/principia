import { AshtrayMatrix } from "./ashtray-matrix";
import type { AshtrayObservation } from "./snapshots";
import { DraftTabs } from "./draft-tabs";
import { Markdown } from "./markdown";
import React from "react";
import { labels } from "./labels";

const AshtrayObservationView = ({ observation, openLink }: {
  readonly observation: AshtrayObservation;
  readonly openLink: (url: string) => void;
}): React.ReactNode => {
  const titleId = React.useId();
  const [selectedLayer, setSelectedLayer] = React.useState<string>();
  const options = React.useMemo(() => observation.layers.toSorted().map(name => ({ label: name, value: name } as const)), [observation.layers]);
  const systems = React.useMemo(() => observation.systems.toSorted(), [observation.systems]);
  const layer = selectedLayer ?? options.find(option => observation.connections.some(connection => connection.layer === option.value))?.value ?? options.at(0)?.value ?? "";
  const entries = React.useMemo(() => observation.connections.filter(connection => connection.layer === layer), [layer, observation.connections]);
  const renderCell = React.useCallback((connections?: AshtrayObservation["connections"]): React.ReactNode => {
    if (!connections) { return <span className="visually-hidden">{labels.noConnections}</span>; }
    return <ul className="ashtray-changes">{connections.map(connection => (
      <li key={connection.id}><Markdown text={connection.description} openLink={openLink} /></li>
    ))}</ul>;
  }, [openLink]);

  return <section className="ashtray-draft ashtray-observation" aria-labelledby={titleId}>
    <header className="ashtray-draft-heading">
      <h1 id={titleId}>{observation.name}</h1>
      <p>{labels.savedToAshtray}</p>
    </header>
    <DraftTabs label="Layers" variant="layer" options={options}
      value={layer} onSelect={setSelectedLayer} focusPanel>
      <AshtrayMatrix rowSystems={systems} columnSystems={systems} entries={entries} caption={`${labels.connectionsBySystem}${layer}`}
        empty={labels.noSystemsInThisObservation} renderCell={renderCell} />
    </DraftTabs>
  </section>;
};

export { AshtrayObservationView };
