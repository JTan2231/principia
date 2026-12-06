import { access, chmod, copyFile, lstat, mkdir, readFile, rename, rm } from "node:fs/promises";
import { isJsonObject, isMissingFile } from "./private-json";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import nodePath from "node:path";
import { sha256File } from "./pin";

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

const runCommand = async (binary: string, args: readonly string[], options: Readonly<CommandOptions> = {}): Promise<CommandResult> => {
  const home = homedir();
  const path = [Bun.env.PATH, "/opt/homebrew/bin", "/usr/local/bin", nodePath.join(home, ".local/bin"), nodePath.join(home, ".cargo/bin")]
    .filter(Boolean)
    .join(nodePath.delimiter);
  return new Promise((resolve) => {
    execFile(
      binary,
      args,
      {
        cwd: options.cwd,
        encoding: "utf8",

        env: { ...Bun.env, PATH: path, ...options.env },
        killSignal: "SIGKILL",
        maxBuffer: maxOutputBytes,
        timeout: options.timeout ?? defaultTimeout,
      },
      (error, stdout, stderr) => {
        if (error) {
          resolve({ error, stderr, stdout });
        } else {
          resolve({ stderr, stdout });
        }
      },
    );
  });
};

const commandError = (result: Readonly<CommandResult>, fallback: string): Error => {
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

const teleteRuntime = async (dataDirectory: string, bundledDirectory: string): Promise<string> => {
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
  const installed = await lstat(binary).catch((error: unknown) => {
    if (!isMissingFile(error)) {
      throw error;
    }
    return;
  });
  if (installed) {
    if (!installed.isFile() || (await sha256File(binary)) !== sha256) {
      throw new Error("The private Telete executable changed.");
    }
    await access(binary, constants.X_OK);
    return binary;
  }
  await mkdir(directory, { mode: privateExecutableMode, recursive: true });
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
  return binary;
};

export { commandError, readObject, runCommand, teleteRuntime, type CommandResult };
