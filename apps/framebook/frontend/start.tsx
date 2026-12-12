import { Icon } from "./controls";
import React from "react";

const startTitle = "Add your first frame";
const startHelp = "Import a PNG or capture, or open a saved workspace.";
const startAdd = "Add frame";
const startOpen = "Open workspace…";

interface StartProps {
  readonly add: () => void;
  readonly open: () => void;
}

const Start = ({ add, open }: StartProps): React.ReactElement => {
  const icon = <b><Icon name="add" size={29} /></b>;
  return <div className="start">
    <div className="empty-frames" aria-hidden="true"><i />{icon}</div>
    <h2>{startTitle}</h2>
    <p>{startHelp}</p>
    <button type="button" className="primary start-button" onClick={add}>
      <Icon name="plus" size={15} />{startAdd}
    </button>
    <button type="button" className="text-action" onClick={open}>{startOpen}</button>
  </div>;
};

export { Start };
export type { StartProps };
