import type { Fields } from "./telete-config-source";
import type { TeleteConfigDocument } from "#src/shared/telete-configuration";
import { readTeleteFields } from "./telete-field-values";

interface Draft {
  readonly document: Readonly<TeleteConfigDocument>;
  readonly source: string;
  readonly fields: Fields | false;
  readonly raw: boolean;
}
const newDraft = (document: Readonly<TeleteConfigDocument>): Draft => {
  const fields = readTeleteFields(document.source);
  return { document, fields, raw: fields === false, source: document.source };
};

export { type Draft, newDraft };
