import type { Field, Fields } from "./telete-config-source";
import { jsonString, setField } from "./telete-field-values";
import React from "react";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { optionalAttribute } from "./optional-attribute";
import { toggles } from "./telete-config-source";

interface FieldProps {
  readonly field: Field;
  readonly fields: Fields;
  readonly onChange: (fields: Fields) => void;
}
const optionValue = (choice: string): string => {
  if (toggles.some(toggle => toggle === choice)) { return choice; }
  return JSON.stringify(choice);
};
const selectedValue = (raw: string, choice?: string): string => {
  if (isDefined(choice)) { return optionValue(choice); }
  return raw;
};
const fieldText = (fields: Fields, name: string): string => {
  const value = fields.get(name);
  if (typeof value === "string") { return value; }
  return "";
};
const updateValue = (props: FieldProps, input: string): void => {
  const { field, fields, onChange } = props;
  if (input === "") { onChange(setField(fields, field.name)); }
  else if (isDefined(field.kind)) { onChange(setField(fields, field.name, input)); }
  else { onChange(setField(fields, field.name, JSON.stringify(input))); }
};
const jsonRows = 2;
const visibleValue = (field: Field, raw: string): string => {
  if (field.kind === "number") { return raw; }
  return jsonString(raw);
};
const FieldInput = (props: FieldProps): React.ReactNode => {
  const { field, fields } = props;
  const { name, kind, placeholder, help } = field;
  const id = React.useId();
  const raw = fieldText(fields, name);
  const choice = field.choices?.find(option => raw === optionValue(option) || jsonString(raw) === option);
  const edit = React.useCallback((event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    updateValue(props, event.target.value);
  }, [props]);
  const description = optionalAttribute(hasText(help), `${id}-help`);
  const choices = kind === "choice" && <select id={id} value={selectedValue(raw, choice)} onChange={edit}>
    <option value="">{placeholder}</option>
    {fields.has(name) && typeof fields.get(name) === "string" && !isDefined(choice) && <option value={raw}>{raw}</option>}
    {field.choices?.map(option => <option key={option} value={optionValue(option)}>{option}</option>)}
  </select>;
  return <label className="telete-field" htmlFor={id}>
    <span>{name}</span>{choices}
    {kind === "json" && <textarea id={id} rows={jsonRows} value={raw} spellCheck={false}
      placeholder={placeholder} aria-describedby={description} onChange={edit} />}
    {(!isDefined(kind) || kind === "number") && <input id={id} type="text" inputMode={optionalAttribute(kind === "number", "numeric")}
      value={visibleValue(field, raw)} placeholder={placeholder} aria-describedby={description} spellCheck={false} onChange={edit} />}
    {hasText(help) && <small id={`${id}-help`}>{help}</small>}
  </label>;
};
export { FieldInput };
