import React from "react";
import { isDefined } from "#src/shared/optional";

type CiField = readonly [label: string, value: string | readonly string[] | false | undefined, format?: "code"];
const renderField = ([label, value, format]: CiField): React.ReactElement | false => {
  if (!isDefined(value) || value === false || value.length === 0) {
    return false;
  }
  let content: React.ReactNode = value;
  if (typeof value !== "string") {
    content = value.map(line => <div key={line}>{line}</div>);
  } else if (format === "code") {
    content = <code>{value}</code>;
  }
  return <React.Fragment key={label}><dt>{label}</dt><dd>{content}</dd></React.Fragment>;
};

const CiFields = ({ fields }: { readonly fields: readonly CiField[]; }): React.ReactNode =>
  <dl className="ci-fields">{fields.map(field => renderField(field))}</dl>;

export { type CiField, CiFields };
