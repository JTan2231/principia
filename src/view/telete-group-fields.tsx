import type { Fields, Group, Value } from "./telete-config-source";
import { FieldInput } from "./telete-field-input";
import React from "react";
import { isDefined } from "#src/shared/optional";
import { setField } from "./telete-field-values";

const emptyFields: Fields = new Map();
const invalidMessage = "Open Raw JSON to correct this object.";
const groupFields = (value?: Value): Fields => {
  if (isDefined(value) && typeof value !== "string") { return value; }
  return emptyFields;
};
const GroupFields = ({ group, fields, onChange }: {
  readonly group: Group; readonly fields: Fields; readonly onChange: (fields: Fields) => void;
}): React.ReactNode => {
  const value = fields.get(group.name);
  const enabled = group.required === true || isDefined(value) && value !== "null";
  const invalid = enabled && typeof value === "string" && value !== "null";
  const nested = groupFields(value);
  const label = `Enable ${group.name}`;
  const setGroup = React.useCallback((next?: Fields) => {
    onChange(setField(fields, group.name, next));
  }, [fields, group.name, onChange]);
  const toggle = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.checked) { setGroup(emptyFields); }
    else { setGroup(); }
  }, [setGroup]);
  const checkbox = group.required !== true && <label className="telete-toggle" title={label}>
    <input type="checkbox" aria-label={label} checked={enabled} onChange={toggle} /></label>;
  const contents = enabled && !invalid && <div className="telete-group-content">
    <div className="telete-field-grid">
      {group.fields.map(field => <FieldInput key={field.name} field={field} fields={nested} onChange={setGroup} />)}
    </div>
    {group.groups?.map(child => <GroupFields key={child.name} group={child} fields={nested} onChange={setGroup} />)}
  </div>;
  return <fieldset className="telete-group">
    <legend>{group.name}{checkbox}</legend>
    {invalid && <p className="dialog-error" role="alert">{invalidMessage}</p>}
    {contents}
  </fieldset>;
};

export { GroupFields };
