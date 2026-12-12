import type { ManagedCiOptions, ManagedCiScope } from "#src/shared/managed-ci";
import { commandError, readObject, runCommand } from "./telete-runtime";
import { projectScopes, readProjectFile, readProjectText, readRootConfig, repositoryFile, rootConfig } from "./telete-discovery";
import { createHash } from "node:crypto";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import nodePath from "node:path";
import { realpath } from "node:fs/promises";

const maxScopeLabelLength = 120;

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
    readProjectText(repository, config),
    isDefined(prepare) && readProjectFile(repository, prepare),
    isDefined(preflight) && readProjectFile(repository, preflight),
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

const defaultScope = async (repository: string, config: string): Promise<ProjectScope> => {
  let label = "Check";
  let selectedEndpoint: ManagedCiScope["endpoint"] = "check";
  if (isJsonObject(readObject(config).deploy)) {
    label = "Check and deploy";
    selectedEndpoint = "deployment";
  }
  // oxlint-disable-next-line sort-keys -- This object participates in previously approved scope fingerprints.
  return projectScope(repository, "default", { label, config: rootConfig, endpoint: selectedEndpoint });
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
    const config = await readRootConfig(repository);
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
  projectRepository,
  selectedScope,
  type ProjectScope,
};
export { projectQueueConfigs } from "./telete-discovery";
