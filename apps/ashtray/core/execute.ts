import type { Input, Request } from "./commands";
import { axisNames, edit } from "./edit";
import { checkRequest, readOnly, required } from "./commands";
import { list, load, move, save, update } from "../io/store";
import type { RecordKey } from "../io/store";
import type { RecordKind } from "./model";
import type { Results } from "../search/search";
import type { Selection } from "./query";
import { search } from "../search/search";
import { select } from "./query";

interface Mutation {
  readonly name: string;
  readonly operation: string;
  readonly id?: string;
  readonly destination?: string;
}
type Result = { readonly names: readonly string[] } | Selection | Results | Mutation;
type Access = "read-only" | "managed" | "standalone";
interface Store {
  readonly root: string;
  readonly access: Access;
}
const recordKind = (path: string): RecordKind => {
  if (path.startsWith("observation ")) { return "observation"; }
  return "draft";
};
const recordName = (args: Input): string => args.matrix ?? args.draft ?? args.observation ?? required(args, "name");
const authorize = (access: Access, request: Request, name: string): void => {
  if (readOnly(request.command) || access === "standalone") { return; }
  if (access === "read-only") { throw new Error("This Ashtray server is read-only."); }
  const rename = request.command.path === "draft rename" || request.command.path === "observation rename";
  if (name.startsWith("principia-") || (rename && request.args.new?.startsWith("principia-") === true)) {
    throw new Error("Use the Principia chat to revise a managed record.");
  }
};
const editMatrix = async (root: string, request: Request, key: RecordKey): Promise<Mutation> => {
  const { name } = key;
  const operation = request.command.path;
  const matrix = await update(root, key, current => edit(current, request));
  if (operation === "change add" || operation === "observation connection add") {
    return { id: `c${matrix.next - 1n}`, name, operation };
  }
  return { id: request.args.id, name, operation };
};
const mutate = async (root: string, request: Request, key: RecordKey): Promise<Mutation> => {
  const { type, name } = key;
  const { command: { path }, args } = request;
  if (path === `${type} create`) { await save(root, key, { mode: "create" }); }
  else if (path === `${type} set`) { await save(root, key, { json: required(args, "json"), mode: "set" }); }
  else if (path === `${type} rename` || path === `${type} delete`) { await move(root, key, args.new); }
  else { return editMatrix(root, request, key); }
  return { destination: args.new, name, operation: path };
};
const namedOperation = async (request: Request, { access, root }: Store, type: RecordKind): Promise<Result> => {
  const { command: { path }, args } = request;
  const name = recordName(args);
  const key = { name, type };
  authorize(access, request, name);
  if (path.endsWith(" list")) { return { names: axisNames(await load(root, key), path.split(" ")[0]) }; }
  if (path.endsWith(" show")) { return select(name, await load(root, key), args); }
  return mutate(root, request, key);
};
const execute = async (request: Request, store: Store): Promise<Result> => {
  checkRequest(request);
  const { command: { path }, args } = request;
  if (path === "search") { return search(store.root, args); }
  const type = recordKind(path);
  if (path === `${type} list`) { return { names: await list(store.root, type) }; }
  return namedOperation(request, store, type);
};
export { type Access, type Result, type Store, execute };
