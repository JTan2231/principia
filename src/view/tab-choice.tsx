import { Icon } from "./icon";
import React from "react";
import type { TabType } from "./workspace-tabs";
import { tabTypes } from "./tab-types";

const TabChoice = ({ type, choose }: { readonly type: TabType; readonly choose: (type: TabType) => void }): React.ReactNode => {
  const { icon, label, description } = tabTypes[type];
  const select = React.useCallback(() => { choose(type); }, [choose, type]);
  return <button type="button" className="tab-choice" onClick={select}>
    <Icon name={icon} size={28} />
    <strong>{label}</strong>
    <span>{description}</span>
  </button>;
};

export { TabChoice };
