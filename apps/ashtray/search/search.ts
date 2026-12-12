import type { Entry, RecordKind } from "../core/model";
import { compareText, overviewOrder } from "../core/query";
import { list, load, message } from "../io/store";
import type { Input } from "../core/commands";
import { pattern } from "./pattern";

interface Hit {
  readonly type: RecordKind;
  readonly name: string;
  readonly entries?: readonly Entry[];
}
interface Results {
  readonly records: readonly Hit[];
  readonly failures: readonly string[];
}
type Matcher = (text: string) => boolean;

const matching = (entry: Entry, matches: Matcher): Entry[] => {
  if ("description" in entry) {
    if (matches(entry.description)) { return [entry]; }
    return [];
  }
  if (entry.references && matches(entry.references)) { return [entry]; }
  if (matches(entry.text)) { return [{ ...entry, references: "" }]; }
  return [];
};
const catalog = async (root: string, type: RecordKind, title?: Matcher): Promise<Results> => {
  try {
    const names = await list(root, type);
    const records = names.filter(name => !title || title(name)).map(name => ({ name, type }));
    return { failures: [], records };
  } catch (error) {
    return { failures: [`list ${type} store: ${message(error)}`], records: [] };
  }
};
const findEntries = async (root: string, catalogs: Results, edge: Matcher): Promise<Results> => {
  const records: Hit[] = [];
  const failures = [...catalogs.failures];
  for (const { name, type } of catalogs.records) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Limit open files and keep errors in catalog order.
      const matrix = await load(root, { name, type });
      const entries = matrix.entries.flatMap(entry => matching(entry, edge)).toSorted(overviewOrder);
      if (entries.length > 0) { records.push({ entries, name, type }); }
    } catch (error) {
      failures.push(`${type} '${name}': ${message(error)}`);
    }
  }
  return { failures, records };
};
const search = async (root: string, args: Input): Promise<Results> => {
  const title = pattern(args.title, args.regex === "true", "--title");
  const edge = pattern(args.edge, args.regex === "true", "--edge");
  const catalogs = await Promise.all([catalog(root, "draft", title), catalog(root, "observation", title)]);
  const records = catalogs.flatMap(result => result.records).toSorted((left, right) =>
    compareText(left.name, right.name) || compareText(left.type, right.type));
  const failures = catalogs.flatMap(result => result.failures);
  if (edge) { return findEntries(root, { failures, records }, edge); }
  return { failures, records };
};
export { type Hit, type Results, search };
