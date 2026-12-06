import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, chmod, copyFile, lstat, mkdir, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { sha256File } from "./pin";
import { isJsonObject, isMissingFile } from "./private-json";

export type CommandResult = { stdout: string; stderr: string; error?: Error };

type CommandOptions = { cwd?: string; env?: Record<string, string>; timeout?: number };

export function teleteEnvironment() {
  const home = homedir();
  const path = [Bun.env.PATH, "/opt/homebrew/bin", "/usr/local/bin", join(home, ".local/bin"), join(home, ".cargo/bin")]
    .filter(Boolean).join(delimiter);
  return { ...Bun.env, PATH: path };
}

export function runCommand(binary: string, args: string[], options: CommandOptions = {}): Promise<CommandResult> {
  return new Promise(resolve => {
    execFile(binary, args, {
      cwd: options.cwd,
      env: { ...teleteEnvironment(), ...options.env },
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      timeout: options.timeout ?? 10_000,
      killSignal: "SIGKILL",
    }, (error, stdout, stderr) => resolve({ stdout, stderr, ...(error ? { error } : {}) }));
  });
}

export function commandError(result: CommandResult, fallback: string) {
  const diagnostic = result.stderr.trim();
  if (diagnostic.startsWith("{")) {
    try {
      const value: unknown = JSON.parse(diagnostic);
      if (isJsonObject(value) && typeof value.error === "string") return new Error(value.error.slice(0, 2048));
    } catch {
      // Preserve text diagnostics if they have no complete JSON error record.
    }
  }
  return new Error(diagnostic.slice(0, 2048) || fallback);
}

export function readObject(raw: string): Record<string, unknown> {
  const value: unknown = JSON.parse(raw);
  if (!isJsonObject(value)) throw new Error("Expected a JSON object.");
  return value;
}

export async function teleteRuntime(dataDirectory: string, bundledDirectory: string): Promise<string> {
  const { commit, target, sha256 } = readObject(await readFile(join(bundledDirectory, "manifest.json"), "utf8"));
  if (target !== "aarch64-apple-darwin" || typeof commit !== "string" || !/^[a-f0-9]{40}$/u.test(commit) ||
      typeof sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(sha256)) {
    throw new Error("The bundled Telete manifest is invalid. Install a verified Principia build.");
  }
  const bundled = join(bundledDirectory, "bin/telete");
  const directory = join(dataDirectory, "telete-runtime", `${commit}-${sha256}`);
  const binary = join(directory, "telete");
  const installed = await lstat(binary).catch((error: unknown) => {
    if (!isMissingFile(error)) throw error;
    return null;
  });
  if (installed) {
    if (!installed.isFile() || await sha256File(binary) !== sha256) throw new Error("The private Telete executable changed.");
    await access(binary, constants.X_OK);
    return binary;
  }
  await mkdir(directory, { mode: 0o700, recursive: true });
  const staging = join(directory, `.telete-${crypto.randomUUID()}`);
  try {
    await copyFile(bundled, staging, constants.COPYFILE_EXCL);
    if (await sha256File(staging) !== sha256) throw new Error("The bundled Telete executable failed verification.");
    await chmod(staging, 0o700);
    await rename(staging, binary);
  } finally {
    await rm(staging, { force: true });
  }
  return binary;
}
