import { projectFields, workflowGroups } from "./telete-config-source";
import { FieldInput } from "./telete-field-input";
import type { Fields } from "./telete-config-source";
import { GroupFields } from "./telete-group-fields";
import React from "react";

const project = "Project";
const TeleteConfigFields = ({ fields, onChange }: { readonly fields: Fields; readonly onChange: (fields: Fields) => void; }): React.ReactNode => {
  const inputs = projectFields.map(field => <FieldInput key={field.name} field={field} fields={fields} onChange={onChange} />);
  return <div className="telete-form-fields">
    <fieldset className="telete-group">
      <legend>{project}</legend>
      <div className="telete-field-grid">{inputs}</div>
    </fieldset>
    {workflowGroups.map(group => <GroupFields key={group.name} group={group} fields={fields} onChange={onChange} />)}
  </div>;
};

export { TeleteConfigFields };
