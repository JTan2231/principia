import React from "react";
import { isDefined } from "#src/shared/optional";
import { optionalAttribute } from "./optional-attribute";

interface TabOption<Tab> {
  readonly value: Tab;
  readonly label: string;
  readonly count?: number;
}
const tabStep = 1;
const tabStop = 0;
const unfocusable = -1;
const styles = {
  configuration: "project-configuration",
  layer: "ashtray-layer",
  operation: "ashtray-operation",
} as const;

const nextIndex = (key: string, selected: number, length: number): number => {
  switch (key) {
    case "ArrowLeft": { return (selected + length - tabStep) % length; }
    case "ArrowRight": { return (selected + tabStep) % length; }
    case "Home": { return 0; }
    case "End": { return length - tabStep; }
    default: { return unfocusable; }
  }
};

const tabIndex = (selected: boolean): number => {
  if (selected) {
    return tabStop;
  }
  return unfocusable;
};

const PanelTabs = <Tab extends string>({
  label, variant, options, value, onSelect, children, panels, focusPanel = false, tabsBelowPanel = false,
}: {
  readonly label: string;
  readonly variant: "layer" | "operation" | "configuration";
  readonly options: readonly TabOption<Tab>[];
  readonly value: Tab;
  readonly onSelect: (value: Tab) => void;
  readonly children?: React.ReactNode;
  readonly panels?: Readonly<Record<Tab, React.ReactNode>>;
  readonly focusPanel?: boolean;
  readonly tabsBelowPanel?: boolean;
}): React.ReactNode => {
  const id = React.useId();
  const selected = options.findIndex(option => option.value === value);
  const navigate = React.useCallback((event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    const next = nextIndex(event.key, selected, options.length);
    if (next >= 0) {
      event.preventDefault();
      event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
      onSelect(options[next].value);
    }
  }, [selected, options, onSelect]);
  const select = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const option = options.find(item => item.value === event.currentTarget.value);
    if (option) {
      onSelect(option.value);
    }
  }, [options, onSelect]);
  const buttons = options.map((option, index) => <button type="button" key={option.value} value={option.value}
    role="tab" id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} aria-selected={index === selected}
    tabIndex={tabIndex(index === selected)} onClick={select} onKeyDown={navigate}>
    {option.label}{isDefined(option.count) && <span className="ashtray-tab-count">{option.count}</span>}
  </button>);
  const tabPanels = options.map((option, index) => <div key={option.value} className={`${styles[variant]}-panel`} role="tabpanel"
    id={`${id}-panel-${index}`} aria-labelledby={`${id}-tab-${index}`} hidden={index !== selected}
    tabIndex={optionalAttribute(focusPanel && index === selected, tabStop)}>
    {panels?.[option.value] ?? (index === selected && children)}
  </div>);
  const tabList = <div className={`panel-tabs ${styles[variant]}-tabs`} role="tablist" aria-label={label}>{buttons}</div>;
  if (tabsBelowPanel) { return <>{tabPanels}{tabList}</>; }
  return <>{tabList}{tabPanels}</>;
};

export { PanelTabs };
