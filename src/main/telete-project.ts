import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ManagedCiOptions, ManagedCiScope } from "../shared/managed-ci";
import { isJsonObject, isMissingFile } from "./private-json";
import { commandError, readObject, runCommand } from "./telete-runtime";

export type ProjectScope = ManagedCiScope & {
  repository: string;
  worktreeParent: string;
  preflight?: string;
  prepare?: string;
  cleanup: boolean;
};

export type PreparedConfig = { config: Record<string, unknown>; env?: Record<string, string> };

export const git = "/usr/bin/git";
export const commitPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;

export async function gitValue(cwd: string, ...args: string[]): Promise<string> {
  const result = await runCommand(git, args, { cwd });
  if (result.error) throw commandError(result, "Git could not inspect the project.");
  // Git paths can contain spaces. Remove only its line terminator.
  return result.stdout.replace(/\n$/u, "");
}

export async function commonDirectory(cwd: string): Promise<string> {
  return realpath(await gitValue(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"));
}

function endpoint(value: unknown): value is ManagedCiScope["endpoint"] {
  return value === "check" || value === "installation" || value === "deployment";
}

function checkDeployment(config: Record<string, unknown>, expected: ManagedCiScope["endpoint"]) {
  if (isJsonObject(config.deploy) !== (expected !== "check")) {
    throw new Error("The Telete config does not match the approved workflow endpoint.");
  }
}

async function repositoryFile(repository: string, value: unknown, field: string): Promise<string> {
  if (typeof value !== "string" || !value || isAbsolute(value)) throw new Error(`Set ${field} to a repository-relative path.`);
  const path = resolve(repository, value);
  const physical = await realpath(path);
  const location = relative(repository, physical);
  if (location === ".." || location.startsWith(`..${sep}`) || isAbsolute(location) || !(await stat(physical)).isFile()) {
    throw new Error(`Select a file inside the repository for ${field}.`);
  }
  return path;
}

async function optionalFile(repository: string, value: unknown, field: string) {
  return value === undefined ? undefined : repositoryFile(repository, value, field);
}

async function projectScope(repository: string, id: string, value: unknown): Promise<ProjectScope> {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(id) || !isJsonObject(value) || typeof value.label !== "string" ||
      !value.label.trim() || value.label.length > 120 || !endpoint(value.endpoint)) {
    throw new Error("Set a valid ID, label, and endpoint for each managed CI scope.");
  }
  const parent = value.worktreeParent ?? "..";
  if (typeof parent !== "string" || !parent || (value.cleanup !== undefined && typeof value.cleanup !== "boolean")) {
    throw new Error("Set a valid worktree parent and cleanup choice for managed CI.");
  }
  const [config, prepare, preflight] = await Promise.all([
    repositoryFile(repository, value.config, "config"),
    optionalFile(repository, value.prepare, "prepare"),
    optionalFile(repository, value.preflight, "preflight"),
  ]);
  const files = await Promise.all([readFile(config, "utf8"), prepare && readFile(prepare), preflight && readFile(preflight)]);
  const digest = createHash("sha256").update(JSON.stringify({ id, value, repository, config, prepare, preflight }));
  for (const file of files) {
    if (file !== undefined) digest.update(createHash("sha256").update(file).digest());
  }
  return {
    id, label: value.label, endpoint: value.endpoint, repository, config, fingerprint: digest.digest("hex"),
    worktreeParent: resolve(repository, parent), prepare, preflight, cleanup: value.cleanup === true,
  };
}

export async function projectRepository(cwd: string): Promise<string | null> {
  const checkout = await runCommand(git, ["rev-parse", "--show-toplevel"], { cwd });
  if (checkout.error) return null;
  return realpath(checkout.stdout.replace(/\n$/u, ""));
}

export async function projectScopes(repository: string): Promise<Record<string, unknown> | null> {
  const descriptor = await readFile(join(repository, "principia-ci.json"), "utf8").catch((error: unknown) => {
    if (!isMissingFile(error)) throw error;
    return null;
  });
  if (descriptor === null) return null;
  const { scopes } = readObject(descriptor);
  if (!isJsonObject(scopes) || Object.keys(scopes).length === 0 || Object.keys(scopes).length > 16) {
    throw new Error("Declare one to sixteen workflow scopes in principia-ci.json.");
  }
  return scopes;
}

async function project(cwd: string): Promise<{ repository: string; scopes: ProjectScope[] } | null> {
  const repository = await projectRepository(cwd);
  if (!repository) return null;
  const scopes = await projectScopes(repository);
  if (scopes) return { repository, scopes: await Promise.all(Object.entries(scopes).map(([id, value]) => projectScope(repository, id, value))) };
  const config = await readFile(join(repository, "telete.json"), "utf8").catch((error: unknown) => {
    if (!isMissingFile(error)) throw error;
    return null;
  });
  if (config === null) return null;
  const deploy = isJsonObject(readObject(config).deploy);
  return { repository, scopes: [await projectScope(repository, "default", {
    label: deploy ? "Check and deploy" : "Check", config: "telete.json", endpoint: deploy ? "deployment" : "check",
  })] };
}

export async function projectOptions(cwd: string): Promise<ManagedCiOptions | null> {
  const selected = await project(cwd);
  if (!selected) return null;
  return { repository: selected.repository, scopes: selected.scopes.map(({ id, label, config, endpoint: end, fingerprint }) =>
    ({ id, label, config, endpoint: end, fingerprint })) };
}

export async function selectedScope(cwd: string, selected: ManagedCiScope): Promise<ProjectScope> {
  const options = await project(cwd);
  const scope = options?.scopes.find(candidate => candidate.id === selected.id);
  if (!scope || scope.fingerprint !== selected.fingerprint) {
    throw new Error("The managed CI workflow changed. Review its config and approve again.");
  }
  return scope;
}

export async function readConfig(path: string, common: string): Promise<Record<string, unknown>> {
  return normalizeConfig(readObject(await readFile(path, "utf8")), path, common);
}

export async function normalizeConfig(config: Record<string, unknown>, path: string, common: string) {
  if (typeof config.repo !== "string" || !config.repo || typeof config.state !== "string" || !config.state) {
    throw new Error("Set repo and state in the selected Telete config.");
  }
  const repo = resolve(dirname(path), config.repo);
  if (await commonDirectory(repo) !== common) throw new Error("The Telete config selects a different Git repository.");
  return { ...config, repo, state: resolve(dirname(path), config.state) };
}

function preparationEnv(value: unknown): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (!isJsonObject(value)) throw new Error("Return an env object from the CI preparation command.");
  const env: Record<string, string> = {};
  for (const [name, setting] of Object.entries(value)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name) || name.startsWith("TELETE_") || typeof setting !== "string" || setting.includes("\0")) {
      throw new Error("The CI preparation command returned an invalid environment setting.");
    }
    // Avoid the inherited __proto__ setter while preserving environment names.
    Object.defineProperty(env, name, { value: setting, enumerable: true });
  }
  return env;
}

export async function prepareConfig(scope: ProjectScope, commit: string, worktree: string, common: string, base: string): Promise<PreparedConfig | { skip: string }> {
  let path = scope.config;
  let inline: Record<string, unknown> | undefined;
  let env: Record<string, string> | undefined;
  if (scope.prepare) {
    const result = await runCommand(scope.prepare, [scope.id, commit, worktree, path, base], { cwd: scope.repository, timeout: 60_000 });
    if (result.error) throw commandError(result, "The CI preparation command failed or timed out.");
    const reply = readObject(result.stdout);
    if (typeof reply.skip === "string" && reply.skip.trim()) return { skip: reply.skip.slice(0, 2048) };
    if (isJsonObject(reply.config)) inline = reply.config;
    else if (typeof reply.config === "string" && reply.config) path = resolve(scope.repository, reply.config);
    else throw new Error("Return a Telete config or a skip reason from the CI preparation command.");
    env = preparationEnv(reply.env);
  }
  const config = await (inline ? normalizeConfig(inline, path, common) : readConfig(path, common));
  checkDeployment(config, scope.endpoint);
  return { config, env };
}
