import { Icon } from "./icon";
import React from "react";

interface PickerOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly title?: string;
}

interface SplitPickerProps<Value extends string> {
  readonly id: string;
  readonly label: string;
  readonly options: readonly PickerOption<Value>[];
  readonly value: Value;
  readonly unavailableLabel?: string;
  readonly disabled: boolean;
  readonly onChange: (value: Value) => void;
}

const step = 1;
const SplitPicker = <Value extends string>({
  id, label, options, value, unavailableLabel, disabled, onChange,
}: SplitPickerProps<Value>): React.ReactNode => {
  const index = options.findIndex(option => option.value === value);
  const current = options.find(option => option.value === value);
  const next = options.at(index + step) ?? options.at(0);
  const cycle = React.useCallback(() => {
    if (next) { onChange(next.value); }
  }, [next, onChange]);
  const select = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const choice = options.find(option => option.value === event.currentTarget.value);
    if (choice) { onChange(choice.value); }
  }, [onChange, options]);
  const name = current?.label ?? unavailableLabel ?? value;
  const dropdown = <select id={id} aria-label={label} title={label} value={value} onChange={select} disabled={disabled}>
    {!current && <option value={value} disabled>{name}</option>}
    {options.map(option => <option key={option.value} value={option.value} title={option.title}>{option.label}</option>)}
  </select>;

  // Keep the native menu, keyboard navigation and dismissal on the chevron alone.
  return <div className="split-picker">
    <button type="button" className="picker-value" disabled={disabled || !next || next.value === value}
      aria-label={`${label} · ${name}. Select next`} title={current?.title ?? name} onClick={cycle}>
      <span>{label}</span><strong>{name}</strong>
    </button>
    <span className="picker-menu">
      <Icon name="chevron" size={15} />
      {dropdown}
    </span>
  </div>;
};

export { SplitPicker };
