import { attemptId, decodeAttempt } from "./managed-attempt";
import { isJsonObject, isMissingFile, readPrivateJson, writePrivateJson } from "./private-json";
import { readdir, rm } from "node:fs/promises";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { JobReport } from "#src/shared/managed-ci";
import { managedDirectory } from "#src/profile/locations";
import nodePath from "node:path";
import { observerConfig } from "./telete-config";
import { withLock } from "#src/filesystem/lock";

const attemptPaths = (directory: string, id: string): Readonly<{ config: string; observer: string; record: string; report: string }> => {
  if (!attemptId.test(id)) {
    throw new Error("Invalid managed CI attempt ID.");
  }
  return {
    config: nodePath.join(directory, `${id}.config.json`),
    observer: nodePath.join(directory, `${id}.observer.json`),
    record: nodePath.join(directory, `${id}.json`),
    report: nodePath.join(directory, `${id}.report.json`),
  };
};

const readConfiguration = async (path: string): Promise<Record<string, unknown>> => {
  const config = await readPrivateJson(path);
  if (!isJsonObject(config)) { throw new Error("The saved CI configuration has an invalid format."); }
  return config;
};

const configRoot = async (path: string): Promise<string> => {
  const { state } = await readConfiguration(path);
  if (typeof state !== "string" || !nodePath.isAbsolute(state)) {
    throw new Error("The saved submission has no queue state root.");
  }
  return state;
};

// Mutations share the record lock. Keep it across the complete phase transition, including Telete commands.
class ManagedStore {
  public readonly profile: string;
  private readonly directory: string;

  public constructor(profile: string) {
    this.profile = profile;
    this.directory = managedDirectory(profile);
  }

  public async ids(): Promise<string[]> {
    const files = await readdir(this.directory).catch((error: unknown) => {
      if (!isMissingFile(error)) {
        throw error;
      }
      return [];
    });
    return files.filter((file) => file.endsWith(".json"))
      .map((file) => nodePath.basename(file, ".json")).filter((id) => attemptId.test(id));
  }

  public async read(id: string): Promise<Attempt | undefined> {
    try {
      return decodeAttempt(id, await readPrivateJson(attemptPaths(this.directory, id).record));
    } catch (error) {
      if (!isMissingFile(error)) { throw error; }
      // oxlint-disable-next-line no-undefined -- Another desktop can delete the attempt after enumeration.
      return undefined;
    }
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The callback owns this attempt until the lock is released.
  public async locked<Value>(id: string, task: (record?: Attempt) => Promise<Value>): Promise<Value> {
    const { record } = attemptPaths(this.directory, id);
    return withLock(record, async () => task(await this.read(id)));
  }

  public async save(record: DeepReadonly<Attempt>): Promise<void> {
    await writePrivateJson(attemptPaths(this.directory, record.status.clientId).record, record);
  }

  public async saveConfig(id: string, config: Readonly<Record<string, unknown>>): Promise<string> {
    const path = attemptPaths(this.directory, id).config;
    await writePrivateJson(path, config);
    return path;
  }

  public async queueConfig(record: DeepReadonly<Attempt>, observer: boolean): Promise<string> {
    const paths = attemptPaths(this.directory, record.status.clientId);
    const raw = await readConfiguration(paths.config);
    const replacement = await observerConfig(paths.config, raw, { common: record.common, observer, primary: record.primary });
    if (!replacement) { return paths.config; }
    await writePrivateJson(paths.observer, replacement);
    return paths.observer;
  }

  public async stateRoot(id: string): Promise<string> {
    const { config, observer } = attemptPaths(this.directory, id);
    return configRoot(config).catch(async () => configRoot(observer));
  }

  public async readReport(id: string): Promise<unknown> {
    return readPrivateJson(attemptPaths(this.directory, id).report);
  }

  public async saveReport(id: string, report: DeepReadonly<JobReport>): Promise<void> {
    await writePrivateJson(attemptPaths(this.directory, id).report, report);
  }

  public async remove(id: string): Promise<void> {
    const { config, observer, record, report } = attemptPaths(this.directory, id);
    // Keep the record discoverable for recovery until every companion file is gone.
    await rm(report, { force: true });
    await rm(observer, { force: true });
    await rm(config, { force: true });
    await rm(record, { force: true });
  }
}

export { ManagedStore };
