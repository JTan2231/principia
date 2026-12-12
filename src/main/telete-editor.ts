import type { Reply, RequestHandlers } from "./rpc-host";
import { TeleteDryRuns, validateTeleteConfig } from "./telete-dry-run";
import { listTeleteConfigs, loadTeleteConfig, resolveTeleteConfig, saveTeleteConfig } from "./telete-configuration";
import { maxIdentifierLength, text } from "./rpc-validation";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteDryRun } from "#src/shared/telete-configuration";

interface EditorHost {
  readonly binary: () => Promise<string>;
  readonly project: (id: string) => Promise<string>;
  readonly publish: (run: DeepReadonly<TeleteDryRun>) => void;
}

const pathLimit = 4096;
const runIdLimit = 43;
const validateId = (id: string): void => {
  text(id, "dry run ID", runIdLimit);
  if (!/^[0-9]{1,10}(?:-[0-9]{1,10}){3}$/u.test(id)) {
    throw new Error("Select a valid dry run.");
  }
};

const validateSource = (source: unknown): void => {
  if (typeof source !== "string") {
    throw new TypeError("Enter a Telete configuration.");
  }
};

class TeleteEditor {
  private readonly host: EditorHost;
  private readonly runs: TeleteDryRuns;
  private closing = false;
  private readonly saves = new Set<Promise<unknown>>();

  public constructor(host: EditorHost) {
    this.host = host;
    this.runs = new TeleteDryRuns(host.binary, host.publish);
  }

  private async project(id: string): Promise<string> {
    text(id, "project ID", maxIdentifierLength);
    return this.host.project(id);
  }

  public readonly requests: RequestHandlers<
    "listTeleteConfigs" | "loadTeleteConfig" | "saveTeleteConfig" | "startTeleteDryRun" | "cancelTeleteDryRun"
  > = {
    cancelTeleteDryRun: ({ runId }): void => {
      validateId(runId);
      this.runs.cancel(runId);
    },
    listTeleteConfigs: async ({ projectId }): Reply<"listTeleteConfigs"> => listTeleteConfigs(await this.project(projectId)),
    loadTeleteConfig: async ({ projectId, path }): Reply<"loadTeleteConfig"> => {
      text(path, "configuration path", pathLimit);
      return loadTeleteConfig(await this.project(projectId), path);
    },
    saveTeleteConfig: async ({ projectId, path, source, version }): Reply<"saveTeleteConfig"> => {
      text(path, "configuration path", pathLimit);
      if (this.closing) { throw new Error("Principia is closing."); }
      text(version, "configuration version", maxIdentifierLength);
      validateSource(source);
      const save = (async (): Reply<"saveTeleteConfig"> =>
        saveTeleteConfig(await this.project(projectId), { path, source, version }, async (file, candidate) =>
          validateTeleteConfig(await this.host.binary(), file, candidate),
        ))();
      this.saves.add(save);
      try {
        return await save;
      } finally {
        this.saves.delete(save);
      }
    },
    startTeleteDryRun: ({ projectId, path, source, runId }): void => {
      text(path, "configuration path", pathLimit);
      validateSource(source);
      validateId(runId);
      this.runs.start(runId, source, async () => resolveTeleteConfig(await this.project(projectId), path, source));
    },
  };

  public async close(): Promise<void> {
    this.closing = true;
    await Promise.allSettled([this.runs.close(), ...this.saves]);
  }
}

export { TeleteEditor };
