import { access, chmod, copyFile, lstat, readFile, rename, rm } from "node:fs/promises";
import { isJsonObject, isMissingFile } from "./private-json";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import nodePath from "node:path";
import { privateDirectory } from "#src/filesystem/directories";
import { promisify } from "node:util";
import { sha256File } from "./pin";
import { withLock } from "#src/filesystem/lock";

const textStart = 0;
const maxOutputBytes = 4_194_304;
const defaultTimeout = 10_000;
const maxDiagnosticLength = 2048;
const privateExecutableMode = 0o700;

interface CommandResult {
  stdout: string;
  stderr: string;
  error?: Error;
}

interface CommandOptions {
  cwd?: string;
  env?: Readonly<Record<string, string>>;
  timeout?: number;
}

const teleteEnvironment = (): NodeJS.ProcessEnv => {
  const home = homedir();
  const cli = Bun.env.PRINCIPIA_TELETE_CLI;
  const path = [Bun.env.PATH, "/opt/homebrew/bin", "/usr/local/bin", nodePath.join(home, ".local/bin"), nodePath.join(home, ".cargo/bin")]
    .filter(Boolean)
    .join(nodePath.delimiter);
  if (typeof cli === "string" && cli.length > 0) { return { ...Bun.env, PATH: nodePath.dirname(cli) + nodePath.delimiter + path }; }
  return { ...Bun.env, PATH: path };
};

// oxlint-disable-next-line typescript/strict-void-return -- execFile exposes its promise overload through util.promisify.custom.
const execute = promisify(execFile);
const runCommand = async (binary: string, args: readonly string[], options: Readonly<CommandOptions> = {}): Promise<CommandResult> => {
  try {
    return await execute(binary, args, {
      cwd: options.cwd,
      encoding: "utf8",
      env: { ...teleteEnvironment(), ...options.env },
      killSignal: "SIGKILL",
      maxBuffer: maxOutputBytes,
      timeout: options.timeout ?? defaultTimeout,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "stdout" in error &&
      typeof error.stdout === "string" &&
      "stderr" in error &&
      typeof error.stderr === "string"
    ) {
      return { error, stderr: error.stderr, stdout: error.stdout };
    }
    throw error;
  }
};

const commandError = (result: Readonly<Pick<CommandResult, "stderr">>, fallback: string): Error => {
  const diagnostic = result.stderr.trim();
  if (diagnostic.startsWith("{")) {
    try {
      const value: unknown = JSON.parse(diagnostic);
      if (isJsonObject(value) && typeof value.error === "string") {
        return new Error(value.error.slice(textStart, maxDiagnosticLength));
      }
    } catch {
      // Preserve text diagnostics if they have no complete JSON error record.
    }
  }
  return new Error(diagnostic.slice(textStart, maxDiagnosticLength) || fallback);
};

const readObject = (raw: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(raw);
  if (!isJsonObject(value)) {
    throw new Error("Expected a JSON object.");
  }
  return value;
};

const installRuntime = async ({
  binary,
  bundled,
  directory,
  sha256,
}: {
  readonly binary: string;
  readonly bundled: string;
  readonly directory: string;
  readonly sha256: string;
}): Promise<void> => {
  await privateDirectory(directory);
  const staging = nodePath.join(directory, `.telete-${crypto.randomUUID()}`);
  try {
    await copyFile(bundled, staging, constants.COPYFILE_EXCL);
    if ((await sha256File(staging)) !== sha256) {
      throw new Error("The bundled Telete executable failed verification.");
    }
    await chmod(staging, privateExecutableMode);
    await rename(staging, binary);
  } finally {
    await rm(staging, { force: true });
  }
};

const runtimePaths = async (
  dataDirectory: string,
  bundledDirectory: string,
): Promise<{ binary: string; bundled: string; directory: string; sha256: string }> => {
  const { commit, target, sha256 } = readObject(await readFile(nodePath.join(bundledDirectory, "manifest.json"), "utf8"));
  if (
    target !== "aarch64-apple-darwin" ||
    typeof commit !== "string" ||
    !/^[a-f0-9]{40}$/u.test(commit) ||
    typeof sha256 !== "string" ||
    !/^[a-f0-9]{64}$/u.test(sha256)
  ) {
    throw new Error("The bundled Telete manifest is invalid. Install a verified Principia build.");
  }
  const bundled = nodePath.join(bundledDirectory, "bin/telete");
  const directory = nodePath.join(dataDirectory, "telete-runtime", `${commit}-${sha256}`);
  const binary = nodePath.join(directory, "telete");
  return { binary, bundled, directory, sha256 };
};

const teleteRuntime = async (dataDirectory: string, bundledDirectory: string): Promise<string> => {
  const { binary, bundled, directory, sha256 } = await runtimePaths(dataDirectory, bundledDirectory);
  return withLock(binary, async () => {
    const installed = await lstat(binary).catch((error: unknown) => {
      if (!isMissingFile(error)) {
        throw error;
      }
    });
    if (installed) {
      if (!installed.isFile() || (await sha256File(binary)) !== sha256) {
        throw new Error("The private Telete executable changed.");
      }
      await access(binary, constants.X_OK);
      return binary;
    }
    await installRuntime({ binary, bundled, directory, sha256 });
    return binary;
  });
};

export { commandError, readObject, runCommand, teleteEnvironment, teleteRuntime, type CommandResult };
