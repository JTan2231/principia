import type { Configuration, Location, Project } from "./telete-discovery";
import type { TeleteConfigDocument, TeleteConfigFile, TeleteConfigSaveResult } from "#src/shared/telete-configuration";
import { commonDirectory, projectRepository } from "./telete-project";
import { configurationFile, readSnapshot } from "./configuration-file";
import { configurationLocation, editorConfigurations } from "./telete-discovery";
import type { DeepReadonly } from "#src/shared/readonly";
import { commitConfiguration } from "./configuration-commit";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import { normalizeConfig } from "./telete-config";
import { withLock } from "#src/filesystem/lock";

const checkoutRoot = async (cwd: string): Promise<string> => {
  const repository = await projectRepository(cwd);
  if (!isDefined(repository) || !repository) {
    throw new Error("Open a Git project to edit its Telete configuration.");
  }
  return repository;
};
const configurationProject = async (cwd: string): Promise<Project> => editorConfigurations(await checkoutRoot(cwd));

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
  // All configurations in a physical checkout share its Git index and HEAD.
  const repository = await checkoutRoot(cwd);
  return withLock(repository, async () => {
    const project = await editorConfigurations(repository);
    const location = await validateEdit(project, document, validate);
    await recheckEdit(cwd, document, location);
    return finishEdit(repository, location, document);
  }, "Wait for the current Telete configuration save to finish.");
};

export { listTeleteConfigs, loadTeleteConfig, resolveTeleteConfig, saveTeleteConfig };
