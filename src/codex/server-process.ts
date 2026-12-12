import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { DeepReadonly } from "#src/shared/readonly";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";
import { spawn } from "node:child_process";

interface ChildOptions {
  readonly binary: string;
  readonly owner: string;
  readonly teleteBinDir?: string;
  readonly namingHelper?: boolean;
  readonly onJobsChanged: () => void;
  readonly codexHome: string;
  readonly cwd: string;
}

const CHILD_SHUTDOWN_MS = 1000;

const childEnvironment = ({ codexHome, owner, teleteBinDir }: ChildOptions): Record<string, string> => {
  const env: Record<string, string> = { CODEX_HOME: codexHome, PRINCIPIA_OWNER_PROFILE: owner };
  for (const name of ["HOME", "USER", "LOGNAME", "PATH", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"]) {
    const value = Bun.env[name];
    if (isDefined(value)) {
      env[name] = value;
    }
  }
  if (isDefined(teleteBinDir)) {
    env.PATH = [teleteBinDir, env.PATH].filter(Boolean).join(nodePath.delimiter);
    env.PRINCIPIA_TELETE_CLI = nodePath.join(teleteBinDir, "telete");
  }
  return env;
};

const waitForExit = async (child: Readonly<Pick<ChildProcessWithoutNullStreams, "once" | "kill">>): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => {
    child.kill("SIGKILL");
    resolve(true);
  }, CHILD_SHUTDOWN_MS);
  child.once("close", () => {
    clearTimeout(timer);
    resolve(true);
  });
  await promise;
};

const namingHelpers = new Set<number>();
const isNamingHelper = (pid: number): boolean => namingHelpers.has(pid);

const spawnServer = (options: ChildOptions): ChildProcessWithoutNullStreams => {
  const overrides: string[] = [];
  if (options.namingHelper === true) { overrides.push("-c", "mcp_servers.principia.enabled=false", "-c", "mcp_servers.ashtray.enabled=false"); }
  const child = spawn(
    options.binary,
    [...overrides, "app-server", "--listen", "stdio://"],
    { cwd: options.cwd, env: childEnvironment(options), stdio: ["pipe", "pipe", "pipe"] },
  );
  const { pid } = child;
  if (options.namingHelper === true && isDefined(pid)) {
    namingHelpers.add(pid);
    child.once("close", () => {
      namingHelpers.delete(pid);
    });
  }
  return child;
};

const stopServer = (child: DeepReadonly<Pick<ChildProcessWithoutNullStreams, "stdin" | "kill" | "signalCode" | "exitCode">>, terminate: boolean): void => {
  child.stdin.end();
  if (terminate && child.exitCode === null && child.signalCode === null) {
    child.kill("SIGTERM");
  }
};

export { type ChildOptions, isNamingHelper, spawnServer, stopServer, waitForExit };
