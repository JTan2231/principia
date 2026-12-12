import { commandError, readObject, runCommand } from "./telete-runtime";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import type { ProjectScope } from "./telete-project";
import { commonDirectory } from "./telete-project";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import nodePath from "node:path";
import { readProjectText } from "./telete-discovery";
import { readRegular } from "#src/filesystem/read";
import { realpath } from "node:fs/promises";

const maxSkipReasonLength = 2048;
const prepareTimeout = 60_000;
const textStart = 0;
interface PreparedConfig {
  config: Record<string, unknown>;
  env?: Record<string, string>;
}

const checkDeployment = (config: Readonly<Record<string, unknown>>, expected: ManagedCiScope["endpoint"]): void => {
  if (isJsonObject(config.deploy) !== (expected !== "check")) {
    throw new Error("The Telete config does not match the approved workflow endpoint.");
  }
};

const normalizeConfig = async (
  config: Readonly<Record<string, unknown>>,
  path: string,
  common: string,
): Promise<Record<string, unknown>> => {
  if (typeof config.repo !== "string" || !config.repo || typeof config.state !== "string" || !config.state) {
    throw new Error("Set repo and state in the selected Telete config.");
  }
  const repo = nodePath.resolve(nodePath.dirname(path), config.repo);
  if ((await commonDirectory(repo)) !== common) {
    throw new Error("The Telete config selects a different Git repository.");
  }

  return { ...config, repo, state: nodePath.resolve(nodePath.dirname(path), config.state) };
};

const readConfig = async (repository: string, path: string, common: string): Promise<Record<string, unknown>> =>
  normalizeConfig(readObject(await readProjectText(repository, path)), path, common);

// The approved preparation hook can select a file outside the worktree.
const readPreparedConfig = async (path: string, common: string): Promise<Record<string, unknown>> => {
  const contents = await readRegular(await realpath(path));
  return normalizeConfig(readObject(contents.toString("utf8")), path, common);
};

const observerConfig = async (
  path: string, config: Readonly<Record<string, unknown>>,
  { common, primary, observer }: Readonly<{ common: string; primary: string; observer: boolean }>,
): Promise<Record<string, unknown> | undefined> => {
  try {
    await normalizeConfig(config, path, common);
    // oxlint-disable-next-line no-undefined -- A valid submission configuration needs no replacement.
    return undefined;
  } catch (error) {
    if (!observer || await commonDirectory(primary) !== common) { throw error; }
    return { ...config, repo: primary };
  }
};

const preparationEnv = (value: unknown): Record<string, string> | undefined => {
  if (!isDefined(value)) {
    // oxlint-disable-next-line no-undefined -- An absent env leaves the job environment intact.
    return undefined;
  }
  if (!isJsonObject(value)) {
    throw new Error("Return an env object from the CI preparation command.");
  }
  const env: Record<string, string> = {};
  for (const [name, setting] of Object.entries(value)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name) || name.startsWith("TELETE_") || typeof setting !== "string" || setting.includes("\0")) {
      throw new Error("The CI preparation command returned an invalid environment setting.");
    }
    // Avoid the inherited __proto__ setter while preserving environment names.
    Object.defineProperty(env, name, { enumerable: true, value: setting });
  }
  return env;
};

interface Revision {
  readonly worktree: string;
  readonly commit: string;
  readonly common: string;
  readonly base: string;
}

const preparedReply = async (
  reply: Readonly<Record<string, unknown>>,
  scope: Readonly<ProjectScope>,
  common: string,
): Promise<PreparedConfig | { skip: string }> => {
  if (typeof reply.skip === "string" && reply.skip.trim()) {
    return { skip: reply.skip.slice(textStart, maxSkipReasonLength) };
  }
  const env = preparationEnv(reply.env);
  if (isJsonObject(reply.config)) {
    return { config: await normalizeConfig(reply.config, scope.config, common), env };
  }
  if (typeof reply.config === "string" && reply.config) {
    return { config: await readPreparedConfig(nodePath.resolve(scope.repository, reply.config), common), env };
  }
  throw new Error("Return a Telete config or a skip reason from the CI preparation command.");
};

const resolvePreparation = async (scope: Readonly<ProjectScope>, revision: Revision): Promise<PreparedConfig | { skip: string }> => {
  if (!isDefined(scope.prepare) || !scope.prepare) {
    return { config: await readConfig(scope.repository, scope.config, revision.common) };
  }
  const result = await runCommand(scope.prepare, [scope.id, revision.commit, revision.worktree, scope.config, revision.base], {
    cwd: scope.repository,
    timeout: prepareTimeout,
  });
  if (result.error) {
    throw commandError(result, "The CI preparation command failed or timed out.");
  }
  return preparedReply(readObject(result.stdout), scope, revision.common);
};

const prepareConfig = async (scope: Readonly<ProjectScope>, revision: Revision): Promise<PreparedConfig | { skip: string }> => {
  const prepared = await resolvePreparation(scope, revision);
  if ("config" in prepared) {
    checkDeployment(prepared.config, scope.endpoint);
  }
  return prepared;
};

export { normalizeConfig, observerConfig, prepareConfig, readConfig };
