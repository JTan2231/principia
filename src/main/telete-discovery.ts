import { containsFile, exists } from "#src/filesystem/paths";
import { realpath, stat } from "node:fs/promises";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteConfigFile } from "#src/shared/telete-configuration";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import { isMissingFile } from "#src/filesystem/directories";
import nodePath from "node:path";
import { readObject } from "./telete-runtime";
import { readRegular } from "#src/filesystem/read";

const maxScopes = 16;
const rootConfig = "telete.json";

type Configuration = TeleteConfigFile & { endpoints: ("check" | "installation" | "deployment")[] };

const repositoryPath = (repository: string, value: unknown, field: string): string => {
  if (typeof value !== "string" || !value || value.includes("\0") || nodePath.isAbsolute(value)) {
    throw new Error(`Set ${field} to a repository-relative path.`);
  }
  return nodePath.resolve(repository, value);
};

const repositoryFile = async (repository: string, value: unknown, field: string): Promise<string> => {
  const path = repositoryPath(repository, value, field);
  const physical = await realpath(path);
  const info = await stat(physical);
  if (!containsFile(repository, physical) || !info.isFile()) {
    throw new Error(`Select a file inside the repository for ${field}.`);
  }
  return path;
};

const readProjectFile = async (repository: string, path: string): Promise<Buffer> => {
  const physical = await realpath(path);
  if (!containsFile(repository, physical)) {
    throw new Error(`Select a file inside the repository for ${path}.`);
  }
  return readRegular(physical);
};

const readProjectText = async (repository: string, path: string): Promise<string> => {
  const data = await readProjectFile(repository, path);
  return data.toString("utf8");
};

const readDescriptor = async (repository: string, name: string): Promise<string | undefined> => {
  try {
    // Descriptor links can point to a shared file. Validate the selected workflow files separately.
    const path = await realpath(nodePath.join(repository, name));
    const data = await readRegular(path);
    return data.toString("utf8");
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
    // oxlint-disable-next-line no-undefined -- Absence selects the fallback descriptor, including for empty files.
    return undefined;
  }
};

const projectScopes = async (repository: string): Promise<Record<string, unknown> | undefined> => {
  const descriptor = await readDescriptor(repository, "principia-ci.json");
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
    return await repositoryFile(repository, rootConfig, "config");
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

const editorPath = (repository: string, config: unknown): string => {
  const target = repositoryPath(repository, config, "config");
  const path = nodePath.relative(repository, target);
  if (!containsFile(repository, target) || path.toLowerCase().split(nodePath.sep).includes(".git")) {
    throw new Error("Select a Telete configuration file in the project worktree.");
  }
  return path;
};

const scopeEntry = (repository: string, id: string, value: unknown): Configuration => {
  if (!isJsonObject(value)) {
    throw new Error(`Set a Telete configuration path for workflow ${id}.`);
  }
  const path = editorPath(repository, value.config);
  const result: Configuration = { endpoints: [], labels: [id], path };
  if (typeof value.label === "string" && value.label.trim()) {
    result.labels = [value.label];
  }
  if (!isDefined(value.prepare) && (value.endpoint === "check" || value.endpoint === "installation" || value.endpoint === "deployment")) {
    result.endpoints.push(value.endpoint);
  }
  return result;
};

const mergeEntry = (first: DeepReadonly<Configuration> | undefined, entry: DeepReadonly<Configuration>): Configuration => ({
  endpoints: [...(first?.endpoints ?? []), ...entry.endpoints],
  labels: [...(first?.labels ?? []), ...entry.labels],
  path: entry.path,
});

interface Project {
  readonly repository: string;
  readonly configurations: ReadonlyMap<string, Configuration>;
}

const editorConfigurations = async (repository: string): Promise<Project> => {
  const scopes = await projectScopes(repository);
  const files = new Map<string, Configuration>();
  if (!scopes || await exists(nodePath.join(repository, rootConfig))) {
    files.set(rootConfig, { endpoints: [], labels: [], path: rootConfig });
  }
  for (const [id, value] of Object.entries(scopes ?? {})) {
    const entry = scopeEntry(repository, id, value);
    files.set(entry.path, mergeEntry(files.get(entry.path), entry));
  }
  return { configurations: files, repository };
};

interface Location {
  readonly file: string;
  readonly configuration: DeepReadonly<Configuration>;
}

const configurationLocation = async (project: DeepReadonly<Project>, path: string): Promise<Location> => {
  const configuration = project.configurations.get(path);
  if (!configuration) {
    throw new Error("Select a Telete configuration file from this project.");
  }
  const file = nodePath.join(project.repository, configuration.path);
  if ((await realpath(nodePath.dirname(file))) !== nodePath.dirname(file)) {
    throw new Error("Select a Telete configuration in a regular project directory.");
  }
  return { configuration, file };
};

const readRootConfig = async (repository: string): Promise<string | undefined> => readDescriptor(repository, rootConfig);

export {
  configurationLocation, editorConfigurations, projectQueueConfigs, projectScopes, readProjectFile, readProjectText,
  readRootConfig, repositoryFile, rootConfig, type Configuration, type Location, type Project,
};
