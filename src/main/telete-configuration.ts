import type { TeleteConfigDocument, TeleteConfigFile, TeleteConfigSaveResult } from "#src/shared/telete-configuration";
import { commonDirectory, projectRepository, projectScopes } from "./telete-project";
import { configurationFile, readSnapshot } from "./configuration-file";
import { isJsonObject, isMissingFile } from "./private-json";
import { lstat, realpath } from "node:fs/promises";
import type { DeepReadonly } from "#src/shared/readonly";
import { commitConfiguration } from "./configuration-commit";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";
import { normalizeConfig } from "./telete-config";

type Configuration = TeleteConfigFile & { endpoints: ("check" | "installation" | "deployment")[] };
interface Project {
  readonly repository: string;
  readonly configurations: ReadonlyMap<string, Configuration>;
}
const saves = new Set<string>();

const configurationRelativePath = (repository: string, path: unknown): string => {
  if (typeof path !== "string" || !path || path.includes("\0") || nodePath.isAbsolute(path)) {
    throw new Error("Set the Telete configuration to a repository-relative file path.");
  }
  const location = nodePath.relative(repository, nodePath.resolve(repository, path));
  const [first] = location.split(nodePath.sep);
  if (!location || first === ".." || nodePath.isAbsolute(location) || location.toLowerCase().split(nodePath.sep).includes(".git")) {
    throw new Error("Select a Telete configuration file in the project worktree.");
  }
  return location;
};

const scopeEntry = (repository: string, id: string, value: unknown): Configuration => {
  if (!isJsonObject(value)) {
    throw new Error(`Set a Telete configuration path for workflow ${id}.`);
  }
  const path = configurationRelativePath(repository, value.config);
  const result: Configuration = { endpoints: [], labels: [id], path };
  if (typeof value.label === "string" && value.label.trim()) {
    result.labels = [value.label];
  }
  if (!isDefined(value.prepare) && (value.endpoint === "check" || value.endpoint === "installation" || value.endpoint === "deployment")) {
    result.endpoints.push(value.endpoint);
  }
  return result;
};

const rootConfiguration = async (repository: string): Promise<boolean> => {
  try {
    await lstat(nodePath.join(repository, "telete.json"));
    return true;
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
    return false;
  }
};

const mergeEntry = (first: DeepReadonly<Configuration> | undefined, entry: DeepReadonly<Configuration>): Configuration => ({
  endpoints: [...(first?.endpoints ?? []), ...entry.endpoints],
  labels: [...(first?.labels ?? []), ...entry.labels],
  path: entry.path,
});
const projectFiles = (
  repository: string,
  scopes: Readonly<Record<string, unknown>> | undefined,
  root: boolean,
): Map<string, Configuration> => {
  const files = new Map<string, Configuration>();
  if (!scopes || root) {
    files.set("telete.json", { endpoints: [], labels: [], path: "telete.json" });
  }
  for (const [id, value] of Object.entries(scopes ?? {})) {
    const entry = scopeEntry(repository, id, value);
    files.set(entry.path, mergeEntry(files.get(entry.path), entry));
  }
  return files;
};
const configurationProject = async (cwd: string): Promise<Project> => {
  const repository = await projectRepository(cwd);
  if (!isDefined(repository) || !repository) {
    throw new Error("Open a Git project to edit its Telete configuration.");
  }
  const scopes = await projectScopes(repository);
  const root = await rootConfiguration(repository);
  return { configurations: projectFiles(repository, scopes, root), repository };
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

const configObject = (source: string): Record<string, unknown> => {
  try {
    const raw: unknown = JSON.parse(source);
    if (isJsonObject(raw)) {
      return raw;
    }
  } catch {
    // Report both malformed JSON and a non-object root with the configuration field diagnostic.
  }
  throw new Error("Enter a valid JSON object for the Telete configuration.");
};
const parseConfiguration = async (project: DeepReadonly<Project>, file: string, source: string): Promise<Record<string, unknown>> => {
  const config = configObject(source);
  const common = await commonDirectory(project.repository);
  await normalizeConfig(config, file, common);
  return config;
};

const listTeleteConfigs = async (cwd: string): Promise<TeleteConfigFile[]> => {
  const project = await configurationProject(cwd);
  return [...project.configurations.values()].map(({ path, labels }: DeepReadonly<Configuration>) => ({ labels: [...labels], path }));
};

const loadTeleteConfig = async (cwd: string, path: string): Promise<TeleteConfigDocument> => {
  const project = await configurationProject(cwd);
  const { file } = await configurationLocation(project, path);
  const snapshot = await readSnapshot(project.repository, path, file);
  return snapshot.document;
};

const resolveTeleteConfig = async (cwd: string, path: string, source?: string): Promise<string> => {
  const project = await configurationProject(cwd);
  const { file } = await configurationLocation(project, path);
  await configurationFile(file);
  if (isDefined(source)) {
    await parseConfiguration(project, file, source);
  }
  return file;
};

const verifyVersion = (actual: string, expected: string): void => {
  if (actual !== expected) {
    throw new Error("The configuration or checkout changed. Reload the saved configuration and review your edits.");
  }
};

type Validator = (path: string, source: string) => Promise<void>;
const endpointsMatch = (configuration: DeepReadonly<Configuration>, deploy: boolean): void => {
  if (configuration.endpoints.some((endpoint) => deploy !== (endpoint !== "check"))) {
    if (deploy) {
      throw new Error("Use an installation or deployment endpoint for this configuration's workflows.");
    }
    throw new Error("Set deploy or use the check endpoint for this configuration's workflows.");
  }
};
const validateEdit = async (
  project: DeepReadonly<Project>,
  document: Readonly<TeleteConfigDocument>,
  validate: Validator,
): Promise<Location> => {
  const location = await configurationLocation(project, document.path);
  const first = await readSnapshot(project.repository, document.path, location.file);
  verifyVersion(first.document.version, document.version);
  const config = await parseConfiguration(project, location.file, document.source);
  endpointsMatch(location.configuration, isJsonObject(config.deploy));
  await validate(location.file, document.source);
  return location;
};

const recheckEdit = async (cwd: string, document: Readonly<TeleteConfigDocument>, previous: Location): Promise<void> => {
  const current = await configurationProject(cwd);
  const latest = await configurationLocation(current, document.path);
  if (
    latest.file !== previous.file ||
    JSON.stringify(latest.configuration.endpoints) !== JSON.stringify(previous.configuration.endpoints)
  ) {
    throw new Error("The project workflows changed. Reload the Telete configuration and review your edits.");
  }
};
const finishEdit = async (repo: string, location: Location, document: Readonly<TeleteConfigDocument>): Promise<TeleteConfigSaveResult> => {
  const snapshot = await readSnapshot(repo, document.path, location.file);
  verifyVersion(snapshot.document.version, document.version);
  return commitConfiguration(repo, snapshot, document.source);
};
const saveTeleteConfig = async (
  cwd: string,
  document: Readonly<TeleteConfigDocument>,
  validate: Validator,
): Promise<TeleteConfigSaveResult> => {
  const project = await configurationProject(cwd);
  if (saves.has(project.repository)) {
    throw new Error("Wait for the current Telete configuration save to finish.");
  }
  saves.add(project.repository);
  try {
    const location = await validateEdit(project, document, validate);
    await recheckEdit(cwd, document, location);
    return await finishEdit(project.repository, location, document);
  } finally {
    saves.delete(project.repository);
  }
};

export { listTeleteConfigs, loadTeleteConfig, resolveTeleteConfig, saveTeleteConfig };
