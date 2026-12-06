import type { ManagedCiOptions, ManagedCiScope } from "#src/shared/managed-ci";
import { commandError, readObject, runCommand } from "./telete-runtime";
import { isJsonObject, isMissingFile } from "./private-json";
import { readFile, realpath, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";

const maxScopeLabelLength = 120;
const maxScopes = 16;

type ProjectScope = ManagedCiScope & {
  repository: string;
  worktreeParent: string;
  preflight?: string;
  prepare?: string;
  cleanup: boolean;
};

const git = "/usr/bin/git";
const commitPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;

const gitValue = async (cwd: string, ...args: readonly string[]): Promise<string> => {
  const result = await runCommand(git, args, { cwd });
  if (result.error) {
    throw commandError(result, "Git could not inspect the project.");
  }
  // Git paths can contain spaces. Remove only its line terminator.
  return result.stdout.replace(/\n$/u, "");
};

const commonDirectory = async (cwd: string): Promise<string> =>
  realpath(await gitValue(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"));

const endpoint = (value: unknown): value is ManagedCiScope["endpoint"] =>
  value === "check" || value === "installation" || value === "deployment";

const repositoryFile = async (repository: string, value: unknown, field: string): Promise<string> => {
  if (typeof value !== "string" || !value || nodePath.isAbsolute(value)) {
    throw new Error(`Set ${field} to a repository-relative path.`);
  }
  const path = nodePath.resolve(repository, value);
  const physical = await realpath(path);
  const location = nodePath.relative(repository, physical);
  const info = await stat(physical);
  if (location === ".." || location.startsWith(`..${nodePath.sep}`) || nodePath.isAbsolute(location) || !info.isFile()) {
    throw new Error(`Select a file inside the repository for ${field}.`);
  }
  return path;
};

const optionalFile = async (repository: string, value: unknown, field: string): Promise<string | undefined> => {
  if (!isDefined(value)) {
    // oxlint-disable-next-line no-undefined -- An omitted preparation path is valid.
    return undefined;
  }
  return repositoryFile(repository, value, field);
};

interface FingerprintInput {
  readonly id: string;
  readonly value: unknown;
  readonly config: string;
  readonly repository: string;
  readonly prepare?: string;
  readonly preflight?: string;
}

const fingerprintScope = async ({ id, value, repository, config, prepare, preflight }: FingerprintInput): Promise<string> => {
  const files = await Promise.all([
    readFile(config, "utf8"),
    isDefined(prepare) && readFile(prepare),
    isDefined(preflight) && readFile(preflight),
  ]);
  // oxlint-disable-next-line sort-keys -- Saved workflow fingerprints depend on this key order.
  const digest = createHash("sha256").update(JSON.stringify({ id, value, repository, config, prepare, preflight }));
  for (const file of files) {
    if (typeof file === "string" || Buffer.isBuffer(file)) {
      digest.update(createHash("sha256").update(file).digest());
    }
  }
  return digest.digest("hex");
};

const cleanupSetting = (value: unknown): boolean => {
  if (!isDefined(value)) {
    return false;
  }
  if (typeof value !== "boolean") {
    throw new TypeError("Set a valid worktree parent and cleanup choice for managed CI.");
  }
  return value;
};

const projectScope = async (repository: string, id: string, value: unknown): Promise<ProjectScope> => {
  if (
    !/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(id) ||
    !isJsonObject(value) ||
    typeof value.label !== "string" ||
    !value.label.trim() ||
    value.label.length > maxScopeLabelLength ||
    !endpoint(value.endpoint)
  ) {
    throw new Error("Set a valid ID, label, and endpoint for each managed CI scope.");
  }
  const parent = value.worktreeParent ?? "..";
  if (typeof parent !== "string" || !parent) {
    throw new Error("Set a valid worktree parent and cleanup choice for managed CI.");
  }
  const cleanup = cleanupSetting(value.cleanup);
  const [config, prepare, preflight] = await Promise.all([
    repositoryFile(repository, value.config, "config"),
    optionalFile(repository, value.prepare, "prepare"),
    optionalFile(repository, value.preflight, "preflight"),
  ]);
  return {
    cleanup,
    config,
    endpoint: value.endpoint,
    fingerprint: await fingerprintScope({ config, id, preflight, prepare, repository, value }),
    id,
    label: value.label,
    preflight,
    prepare,
    repository,
    worktreeParent: nodePath.resolve(repository, parent),
  };
};

interface Project {
  repository: string;
  scopes: ProjectScope[];
}

const readDescriptor = async (path: string): Promise<string | undefined> => {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
    // oxlint-disable-next-line no-undefined -- Absence selects the fallback descriptor, including for empty files.
    return undefined;
  }
};

const projectScopes = async (repository: string): Promise<Record<string, unknown> | undefined> => {
  const descriptor = await readDescriptor(nodePath.join(repository, "principia-ci.json"));
  if (!isDefined(descriptor)) {
    return descriptor;
  }
  const { scopes } = readObject(descriptor);
  if (!isJsonObject(scopes) || Object.keys(scopes).length === 0 || Object.keys(scopes).length > maxScopes) {
    throw new Error("Declare one to sixteen workflow scopes in principia-ci.json.");
  }
  return scopes;
};

const rootQueueConfig = async (repository: string): Promise<string> => {
  try {
    return await repositoryFile(repository, "telete.json", "config");
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
    return "";
  }
};

const scopeQueueConfig = async (repository: string, scope: unknown): Promise<string> => {
  if (!isJsonObject(scope)) {
    throw new TypeError("Set a Telete configuration for the workflow scope.");
  }
  return repositoryFile(repository, scope.config, "config");
};

const checkQueueConfigErrors = (results: readonly Readonly<PromiseSettledResult<unknown>>[]): void => {
  const failure = results.find((result) => result.status === "rejected");
  if (failure) {
    const error: unknown = failure.reason;
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Could not read the project's Telete configuration.");
  }
};

const projectQueueConfigs = async (repository: string): Promise<string[]> => {
  const [scopes, root] = await Promise.allSettled([projectScopes(repository), rootQueueConfig(repository)]);
  const files = [root];
  if (scopes.status === "fulfilled") {
    const declared = Object.values(scopes.value ?? {});
    files.unshift(...await Promise.allSettled(declared.map(async (scope: unknown) => scopeQueueConfig(repository, scope))));
  }
  const available = files.filter((file: Readonly<PromiseSettledResult<string>>) => file.status === "fulfilled");
  const configs = available.map(({ value }) => value).filter(Boolean);
  if (configs.length === 0) {
    checkQueueConfigErrors([scopes, ...files]);
  }
  return [...new Set(configs)];
};

const defaultScope = async (repository: string, config: string): Promise<ProjectScope> => {
  let label = "Check";
  let selectedEndpoint: ManagedCiScope["endpoint"] = "check";
  if (isJsonObject(readObject(config).deploy)) {
    label = "Check and deploy";
    selectedEndpoint = "deployment";
  }
  // oxlint-disable-next-line sort-keys -- This object participates in previously approved scope fingerprints.
  return projectScope(repository, "default", { label, config: "telete.json", endpoint: selectedEndpoint });
};

const projectRepository = async (cwd: string): Promise<string | undefined> => {
  const checkout = await runCommand(git, ["rev-parse", "--show-toplevel"], { cwd });
  if (!checkout.error) {
    return realpath(checkout.stdout.replace(/\n$/u, ""));
  }
  // oxlint-disable-next-line no-undefined -- The directory can be outside a Git repository.
  return undefined;
};
const project = async (cwd: string): Promise<Project | undefined> => {
  const repository = await projectRepository(cwd);
  if (isDefined(repository)) {
    const scopes = await projectScopes(repository);
    if (scopes) {
      return {
        repository,
        scopes: await Promise.all(
          Object.entries(scopes).map(async ([id, value]: readonly [string, unknown]) => projectScope(repository, id, value)),
        ),
      };
    }
    const config = await readDescriptor(nodePath.join(repository, "telete.json"));
    if (isDefined(config)) {
      return { repository, scopes: [await defaultScope(repository, config)] };
    }
  }
  // oxlint-disable-next-line no-undefined -- The repository has no usable CI descriptor.
  return undefined;
};

const projectOptions = async (cwd: string): Promise<ManagedCiOptions | null> => {
  const selected = await project(cwd);
  if (!selected) {
    // oxlint-disable-next-line unicorn/no-null -- Desktop RPC returns null when CI is unavailable.
    return null;
  }
  return {
    repository: selected.repository,
    scopes: selected.scopes.map(({ id, label, config, endpoint: end, fingerprint }: Readonly<ProjectScope>) => ({
      config,
      endpoint: end,
      fingerprint,
      id,
      label,
    })),
  };
};

const selectedScope = async (cwd: string, selected: Readonly<ManagedCiScope>): Promise<ProjectScope> => {
  const options = await project(cwd);
  if (!options) {
    throw new Error("The managed CI workflow changed. Review its config and approve again.");
  }
  const scope = options.scopes.find((candidate: Readonly<ProjectScope>) => candidate.id === selected.id);
  if (!scope || scope.fingerprint !== selected.fingerprint) {
    throw new Error("The managed CI workflow changed. Review its config and approve again.");
  }
  return scope;
};

export {
  commitPattern,
  commonDirectory,
  git,
  gitValue,
  projectOptions,
  projectQueueConfigs,
  projectRepository,
  projectScopes,
  selectedScope,
  type ProjectScope,
};
