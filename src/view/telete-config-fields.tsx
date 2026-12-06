import { useCallback, useId } from "react";
import { parseJson, projectFields, setField, toggles, workflowGroups } from "./telete-config-source";
import type { Field, Fields, Group } from "./telete-config-source";

type FieldChange = (fields: Fields) => void;
const emptyFields: Fields = new Map();

function optionValue(choice: string) {
  return toggles.some(toggle => toggle === choice) ? choice : JSON.stringify(choice);
}

function FieldInput({ field, fields, onChange }: { field: Field; fields: Fields; onChange: FieldChange }) {
  const id = useId();
  const { name, kind, placeholder, help } = field;
  const value = fields.get(name);
  const raw = typeof value === "string" ? value : undefined;
  const parsed = raw === undefined ? undefined : parseJson(raw);
  const text = typeof parsed === "string" ? parsed : raw ?? "";
  const choice = field.choices?.find(option => raw === optionValue(option) || parsed === option);
  const selection = choice === undefined ? raw ?? "" : optionValue(choice);
  function set(value_: string | undefined) {
    onChange(setField(fields, name, value_));
  }
  return <label className="telete-field" htmlFor={id}>
    <span>{name}</span>
    {kind === "choice" && <select id={id} value={selection}
      onChange={event => set(event.target.value || undefined)}>
      <option value="">{placeholder}</option>
      {raw !== undefined && choice === undefined && <option value={raw}>{raw}</option>}
      {field.choices?.map(option => <option key={option} value={optionValue(option)}>{option}</option>)}
    </select>}
    {kind === "json" && <textarea id={id} rows={2} value={raw ?? ""} spellCheck={false}
      placeholder={placeholder} aria-describedby={help ? `${id}-help` : undefined}
      onChange={event => set(event.target.value || undefined)} />}
    {(kind === undefined || kind === "number") && <input id={id} type="text"
      inputMode={kind === "number" ? "numeric" : undefined}
      value={kind === "number" ? raw ?? "" : text}
      placeholder={placeholder} aria-describedby={help ? `${id}-help` : undefined}
      spellCheck={false} onChange={event => {
        const input = event.target.value;
        set(input === "" ? undefined : kind === "number" ? input : JSON.stringify(input));
      }} />}
    {help && <small id={`${id}-help`}>{help}</small>}
  </label>;
}

function GroupFields({ group, fields, onChange }: { group: Group; fields: Fields; onChange: FieldChange }) {
  const value = fields.get(group.name);
  const nested = value instanceof Map ? value : undefined;
  const enabled = group.required === true || value !== undefined && value !== "null";
  const label = `Enable ${group.name}`;
  const invalidShape = enabled && !nested && value !== undefined && value !== "null";
  const setGroup = useCallback((next: Fields) => {
    onChange(setField(fields, group.name, next));
  }, [fields, group.name, onChange]);
  return <fieldset className="telete-group">
    <legend>{group.name}{group.required !== true && <label className="telete-toggle" title={label}>
      <input type="checkbox" aria-label={label} checked={enabled} onChange={event => {
        onChange(setField(fields, group.name, event.target.checked ? new Map() : undefined));
      }} />
    </label>}</legend>
    {invalidShape && <p className="dialog-error" role="alert">Open Raw JSON to correct this object.</p>}
    {enabled && !invalidShape && <div className="telete-group-content">
      <div className="telete-field-grid">
        {group.fields.map(field => <FieldInput key={field.name} field={field} fields={nested ?? emptyFields} onChange={setGroup} />)}
      </div>
      {group.groups?.map(child => <GroupFields key={child.name} group={child} fields={nested ?? emptyFields} onChange={setGroup} />)}
    </div>}
  </fieldset>;
}

export function TeleteConfigFields({ fields, onChange }: { fields: Fields; onChange: FieldChange }) {
  return <div className="telete-form-fields">
    <fieldset className="telete-group">
      <legend>Project</legend>
      <div className="telete-field-grid">
        {projectFields.map(field => <FieldInput key={field.name} field={field} fields={fields} onChange={onChange} />)}
      </div>
    </fieldset>
    {workflowGroups.map(group => <GroupFields key={group.name} group={group} fields={fields} onChange={onChange} />)}
  </div>;
}
