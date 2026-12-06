import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, link, lstat, open, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { TeleteConfigDocument, TeleteConfigFile, TeleteConfigSaveResult } from "../shared/telete-configuration";
import { isJsonObject, isMissingFile } from "./private-json";
import { commitPattern, commonDirectory, git, gitValue, normalizeConfig, projectRepository, projectScopes } from "./telete-project";
import { commandError, readObject, runCommand } from "./telete-runtime";

type Configuration = TeleteConfigFile & { endpoints: ("check" | "installation" | "deployment")[] };
type Project = { repository: string; configurations: Map<string, Configuration> };
type ConfigurationFile = { data: Buffer; mode: number };

const gitOptions = ["-c", "core.hooksPath=/dev/null", "--literal-pathspecs"];
const saves = new Set<string>();

function configurationRelativePath(repository: string, path: unknown): string {
  if (typeof path !== "string" || !path || path.includes("\0") || isAbsolute(path)) {
    throw new Error("Set the Telete configuration to a repository-relative file path.");
  }
  const location = relative(repository, resolve(repository, path));
  const [first] = location.split(sep);
  if (!location || first === ".." || isAbsolute(location) || location.toLowerCase().split(sep).includes(".git")) {
    throw new Error("Select a Telete configuration file in the project worktree.");
  }
  return location;
}

async function configurationProject(cwd: string): Promise<Project> {
  const repository = await projectRepository(cwd);
  if (!repository) throw new Error("Open a Git project to edit its Telete configuration.");
  const scopes = await projectScopes(repository);
  const configurations = new Map<string, Configuration>();
  const rootConfig = await lstat(join(repository, "telete.json")).catch((error: unknown) => {
    if (!isMissingFile(error)) throw error;
    return null;
  });
  if (scopes === null || rootConfig) {
    configurations.set("telete.json", { path: "telete.json", labels: [], endpoints: [] });
  }
  if (scopes) {
    for (const [id, value] of Object.entries(scopes)) {
      if (!isJsonObject(value)) throw new Error(`Set a Telete configuration path for workflow ${id}.`);
      const path = configurationRelativePath(repository, value.config);
      const configuration = configurations.get(path) ?? { path, labels: [], endpoints: [] };
      configuration.labels.push(typeof value.label === "string" && value.label.trim() ? value.label : id);
      // A preparation hook selects the effective configuration and endpoint checks apply there.
      if (value.prepare === undefined && (value.endpoint === "check" || value.endpoint === "installation" || value.endpoint === "deployment")) {
        configuration.endpoints.push(value.endpoint);
      }
      configurations.set(path, configuration);
    }
  }
  return { repository, configurations };
}

async function configurationLocation(project: Project, path: string) {
  const configuration = project.configurations.get(path);
  if (!configuration) throw new Error("Select a Telete configuration file from this project.");
  const file = join(project.repository, configuration.path);
  if (await realpath(dirname(file)) !== dirname(file)) {
    throw new Error("Select a Telete configuration in a regular project directory.");
  }
  return { file, configuration };
}

async function configurationFile(path: string): Promise<ConfigurationFile | null> {
  // oxlint-disable-next-line eslint/no-bitwise -- Combine the POSIX flags to read only regular files without following links.
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const handle = await open(path, flags).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ELOOP") {
      throw new Error("Select a regular file for the Telete configuration.");
    }
    if (!isMissingFile(error)) throw error;
    return null;
  });
  if (!handle) return null;
  try {
    const entry = await handle.stat();
    if (!entry.isFile()) throw new Error("Select a regular file for the Telete configuration.");
    // oxlint-disable-next-line eslint/no-bitwise -- Preserve only the file permission bits.
    return { data: await handle.readFile(), mode: entry.mode & 0o777 };
  } finally {
    await handle.close();
  }
}

async function checkoutState(repository: string, path: string) {
  const records = (await gitValue(repository, ...gitOptions, "--no-optional-locks", "status",
    "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--ignored=matching", "--no-renames", "--", path)).split("\0");
  const commit = records.find(record => record.startsWith("# branch.oid "))?.slice("# branch.oid ".length);
  const branch = records.find(record => record.startsWith("# branch.head "))?.slice("# branch.head ".length);
  if (!commit || !branch || (commit !== "(initial)" && !commitPattern.test(commit))) {
    throw new Error("Git could not read the checkout revision.");
  }
  const change = records.find(record => record.length > 0 && !record.startsWith("# ")) ?? "";
  return { commit, branch, change };
}

async function readSnapshot(project: Project, path: string, file: string) {
  const [original, checkout] = await Promise.all([configurationFile(file), checkoutState(project.repository, path)]);
  const fingerprint = createHash("sha256").update(JSON.stringify({ file, checkout, mode: original?.mode }));
  if (original) fingerprint.update(original.data);
  const document: TeleteConfigDocument = {
    path, source: original?.data.toString("utf8") ?? "{}\n", version: fingerprint.digest("hex"),
  };
  return { file, original, checkout, document };
}

async function parseConfiguration(project: Project, file: string, source: string) {
  let config: Record<string, unknown>;
  try {
    config = readObject(source);
  } catch {
    throw new Error("Enter a valid JSON object for the Telete configuration.");
  }
  const common = await commonDirectory(project.repository);
  await normalizeConfig(config, file, common);
  return config;
}

export async function listTeleteConfigs(cwd: string): Promise<TeleteConfigFile[]> {
  const project = await configurationProject(cwd);
  return [...project.configurations.values()].map(({ path, labels }) => ({ path, labels }));
}

export async function loadTeleteConfig(cwd: string, path: string): Promise<TeleteConfigDocument> {
  const project = await configurationProject(cwd);
  const { file } = await configurationLocation(project, path);
  return (await readSnapshot(project, path, file)).document;
}

export async function resolveTeleteConfig(cwd: string, path: string, source?: string): Promise<string> {
  const project = await configurationProject(cwd);
  const { file } = await configurationLocation(project, path);
  await configurationFile(file);
  if (source !== undefined) await parseConfiguration(project, file, source);
  return file;
}

async function writeConfiguration(path: string, data: Buffer, mode: number, expected: ConfigurationFile | null): Promise<void> {
  const temporary = join(dirname(path), `.principia-telete-${randomUUID()}`);
  try {
    await writeFile(temporary, data, { flag: "wx", mode });
    await chmod(temporary, mode);
    if (expected) {
      const current = await configurationFile(path);
      if (!current || current.mode !== expected.mode || !current.data.equals(expected.data)) {
        throw new Error("The configuration file changed during the save.");
      }
      await rename(temporary, path);
    } else {
      await link(temporary, path);
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

function verifyVersion(actual: string, expected: string): void {
  if (actual !== expected) throw new Error("The configuration or checkout changed. Reload the saved configuration and review your edits.");
}

function hasStagedChanges(change: string): boolean {
  return change.startsWith("u ") || (change.startsWith("1 ") && change[2] !== ".");
}

function verifyStaging(change: string): void {
  if (hasStagedChanges(change)) {
    throw new Error("Resolve or unstage the existing Git changes to this configuration before saving.");
  }
}

type ConfigurationSnapshot = Awaited<ReturnType<typeof readSnapshot>>;

async function restoreConfiguration(
  project: Project, snapshot: ConfigurationSnapshot, data: Buffer, { written, addedIntent }: { written: boolean; addedIntent: boolean },
) {
  const { file, original, checkout, document: { path } } = snapshot;
  const pending = await checkoutState(project.repository, path);
  if (pending.commit !== checkout.commit || pending.branch !== checkout.branch || hasStagedChanges(pending.change)) return;
  if (addedIntent && pending.change.startsWith("1 .A ")) {
    await gitValue(project.repository, ...gitOptions, "rm", "--cached", "--quiet", "--", path);
  }
  if (!written) return;
  const current = await configurationFile(file);
  if (!current || current.mode !== (original?.mode ?? 0o600) || !current.data.equals(data)) return;
  await (original ? writeConfiguration(file, original.data, original.mode, current) : rm(file));
}

async function commitConfiguration(project: Project, snapshot: ConfigurationSnapshot, source: string): Promise<TeleteConfigSaveResult> {
  const { file, original, checkout, document } = snapshot;
  const { path } = document;
  if (checkout.change.startsWith("!")) throw new Error("Make the configuration eligible for Git tracking before saving.");
  verifyStaging(checkout.change);
  const data = Buffer.from(source);
  const changed = original?.data.equals(data) !== true;
  if (!changed && !checkout.change) return { document, commit: null };

  let written = false;
  let addedIntent = false;
  try {
    if (changed) {
      await writeConfiguration(file, data, original?.mode ?? 0o600, original);
      written = true;
    }
    if (!original || checkout.change.startsWith("?")) {
      await gitValue(project.repository, ...gitOptions, "add", "--intent-to-add", "--", path);
      addedIntent = true;
    }
    const pending = await readSnapshot(project, path, file);
    if (pending.checkout.commit !== checkout.commit || pending.checkout.branch !== checkout.branch || pending.original?.data.equals(data) !== true) {
      throw new Error("The configuration or checkout changed during the save.");
    }
    verifyStaging(pending.checkout.change);
    if (!pending.checkout.change) return { document: pending.document, commit: null };
    const result = await runCommand(git, [...gitOptions, "commit", "--only", "--message", "Configure Telete", "--", path], {
      cwd: project.repository, timeout: 30_000,
    });
    if (result.error) throw commandError(result, "Git could not commit the Telete configuration.");
  } catch (error) {
    try {
      await restoreConfiguration(project, snapshot, data, { written, addedIntent });
    } catch {
      throw new Error(`${error instanceof Error ? error.message : "Git could not commit the Telete configuration."} Review the configuration file and Git index before retrying.`, { cause: error });
    }
    throw error;
  }
  const saved = await readSnapshot(project, path, file);
  return { document: saved.document, commit: saved.checkout.commit };
}

export async function saveTeleteConfig(
  cwd: string,
  { path, source, version }: TeleteConfigDocument,
  validate: (absolutePath: string, source: string) => Promise<void>,
): Promise<TeleteConfigSaveResult> {
  const project = await configurationProject(cwd);
  if (saves.has(project.repository)) throw new Error("Wait for the current Telete configuration save to finish.");
  saves.add(project.repository);
  try {
    const { file, configuration } = await configurationLocation(project, path);
    const first = await readSnapshot(project, path, file);
    verifyVersion(first.document.version, version);
    const config = await parseConfiguration(project, file, source);
    const deploy = isJsonObject(config.deploy);
    if (configuration.endpoints.some(endpoint => deploy !== (endpoint !== "check"))) {
      throw new Error(deploy ? "Use an installation or deployment endpoint for this configuration's workflows."
        : "Set deploy or use the check endpoint for this configuration's workflows.");
    }
    await validate(file, source);

    const current = await configurationProject(cwd);
    const latest = await configurationLocation(current, path);
    if (latest.file !== file || JSON.stringify(latest.configuration.endpoints) !== JSON.stringify(configuration.endpoints)) {
      throw new Error("The project workflows changed. Reload the Telete configuration and review your edits.");
    }
    const snapshot = await readSnapshot(project, path, file);
    verifyVersion(snapshot.document.version, version);
    return await commitConfiguration(project, snapshot, source);
  } finally {
    saves.delete(project.repository);
  }
}
