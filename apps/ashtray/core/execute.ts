import type { Input, Request } from "./commands";
import { axisNames, edit } from "./edit";
import { checkRequest, readOnly, required } from "./commands";
import { list, load, move, save, update } from "../io/store";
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
const editMatrix = async (request: Request, type: RecordKind, name: string): Promise<Mutation> => {
  const operation = request.command.path;
  const matrix = await update(type, name, current => edit(current, request));
  if (operation === "change add" || operation === "observation connection add") {
    return { id: `c${matrix.next - 1n}`, name, operation };
  }
  return { id: request.args.id, name, operation };
};
const mutate = async (request: Request, type: RecordKind, name: string): Promise<Mutation> => {
  const { command: { path }, args } = request;
  if (path === `${type} create`) { await save(type, name, { mode: "create" }); }
  else if (path === `${type} set`) { await save(type, name, { json: required(args, "json"), mode: "set" }); }
  else if (path === `${type} rename` || path === `${type} delete`) { await move(type, name, args.new); }
  else { return editMatrix(request, type, name); }
  return { destination: args.new, name, operation: path };
};
const namedOperation = async (request: Request, access: Access, type: RecordKind): Promise<Result> => {
  const { command: { path }, args } = request;
  const name = recordName(args);
  authorize(access, request, name);
  if (path.endsWith(" list")) { return { names: axisNames(await load(type, name), path.split(" ")[0]) }; }
  if (path.endsWith(" show")) { return select(name, await load(type, name), args); }
  return mutate(request, type, name);
};
const execute = async (request: Request, access: Access): Promise<Result> => {
  checkRequest(request);
  const { command: { path }, args } = request;
  if (path === "search") { return search(args); }
  const type = recordKind(path);
  if (path === `${type} list`) { return { names: await list(type) }; }
  return namedOperation(request, access, type);
};
export { type Access, type Result, execute };
