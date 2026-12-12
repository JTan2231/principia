import { randomUUID } from "node:crypto";
import { lstat, mkdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { imageFrame, type Frame, type Workspace, validateFrame } from "../core/model.js";
import { assetList } from "./assets.js";
import { dataURL, exists, pngBytes, pngSize, readRegular } from "./files.js";
import { readLegacy } from "./legacy.js";
import { withWorkspaceLock } from "./lock.js";
import { readNative, writeNative, type SaveOptions, type SaveResult } from "./native.js";
import { renderPNG, verifyPNG } from "./png.js";

function absolute(path: string): string {
  if (typeof path !== "string" || !path.trim()) throw new Error("Choose a file or folder.");
  return resolve(path.startsWith("~/") ? join(homedir(), path.slice(2)) : path);
}

function suffix(path: string): string {
  return extname(path).toLowerCase();
}

function requireNative(path: string): void {
  if (suffix(path) !== ".framebook")
    throw new Error("Save the workspace with the .framebook extension.");
}

// Resolve the nearest existing ancestor before creating an output directory.
// This also detects destinations inside packages reached through a symlink.
async function resolvedParent(path: string): Promise<string> {
  let current = dirname(path);
  const tail: string[] = [];
  while (!(await exists(current))) {
    tail.unshift(basename(current));
    current = dirname(current);
  }
  return join(await realpath(current), ...tail);
}

async function checkOutput(path: string, workspacePath?: string): Promise<void> {
  let parent = await resolvedParent(path);
  const source = workspacePath === undefined ? undefined : absolute(workspacePath);
  while (true) {
    if ([".framebook", ".swiftuicanvas"].includes(suffix(parent)) || parent === source) {
      throw new Error("Choose an output path outside the workspace or capture package.");
    }
    const next = dirname(parent);
    if (next === parent) return;
    parent = next;
  }
}

export async function importFrame(input: string): Promise<Frame> {
  const path = absolute(input);
  if (suffix(path) === ".png") {
    const bytes = await readRegular(path);
    const size = pngSize(bytes);
    await verifyPNG(bytes, size);
    return imageFrame(dataURL(bytes), size.width, size.height, basename(path, extname(path)) || "Image");
  }
  if (suffix(path) === ".swiftuicanvas") {
    const frames = await readLegacy(path);
    if (frames.length === 1) return { ...frames[0], id: randomUUID() };
    throw new Error("Open the workspace to import all its frames, or select a single capture.");
  }
  throw new Error("Choose a PNG or a single .swiftuicanvas capture.");
}

export async function openWorkspaceWithRevision(
  input: string,
): Promise<{ workspace: Workspace; revision: string | null }> {
  const path = absolute(input);
  switch (suffix(path)) {
    case ".framebook":
      return withWorkspaceLock(path, () => readNative(path));
    case ".swiftuicanvas":
      return { workspace: await readLegacy(path), revision: null };
    case ".png":
      return { workspace: [await importFrame(path)], revision: null };
    default:
      throw new Error("Choose a .framebook workspace, a .swiftuicanvas package, or a PNG.");
  }
}

export async function openWorkspace(path: string): Promise<Workspace> {
  return (await openWorkspaceWithRevision(path)).workspace;
}

export async function saveWorkspaceWithRevision(
  input: string,
  workspace: Workspace,
  options: SaveOptions = {},
): Promise<SaveResult> {
  const path = absolute(input);
  requireNative(path);
  await checkOutput(path);
  await mkdir(dirname(path), { recursive: true });
  return withWorkspaceLock(path, () => writeNative(path, workspace, options));
}

export async function saveWorkspace(
  path: string,
  workspace: Workspace,
  options: SaveOptions = {},
): Promise<string[]> {
  return (await saveWorkspaceWithRevision(path, workspace, options)).paths;
}

export async function editWorkspace<T>(
  input: string,
  edit: (workspace: Workspace) => T | Promise<T>,
): Promise<{ result: T; paths: string[]; workspace: Workspace }> {
  const path = absolute(input);
  requireNative(path);
  await checkOutput(path);
  return withWorkspaceLock(path, async () => {
    const { workspace } = await readNative(path);
    const result = await edit(workspace);
    const { paths } = await writeNative(path, workspace, {});
    return { result, paths, workspace };
  });
}

export async function exportFrame(
  frame: Frame,
  output: string,
  workspacePath?: string,
): Promise<string> {
  const path = absolute(output);
  if (suffix(path) !== ".png") throw new Error("Use the .png extension for a single frame export.");
  await checkOutput(path, workspacePath);
  if ((await exists(path)) && !(await lstat(path)).isFile())
    throw new Error("Choose a regular PNG file.");
  validateFrame(frame);
  for (const { name, dimensions } of assetList(frame.manifest)) {
    await verifyPNG(pngBytes(frame.images[name]), dimensions);
  }
  await mkdir(dirname(path), { recursive: true });
  const stage = join(dirname(path), ".framebook-export-" + randomUUID());
  try {
    await writeFile(stage, await renderPNG(frame), { flag: "wx" });
    await rename(stage, path);
  } finally {
    await rm(stage, { force: true });
  }
  return path;
}

export function exportPrompt(frames: Frame[], paths: string[]): string {
  if (frames.length !== paths.length) throw new Error("Each exported frame needs a path.");
  const sections = [
    `Here are ${frames.length} keyframes of a sequence the user is intended to experience:`,
  ];
  frames.forEach((frame, index) => {
    const comments = frame.comments
      .split(/\r\n|\r|\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const lines = [
      `${index + 1}. ${absolute(paths[index])}`,
      ...comments.map((c, i) => `   ${i + 1}. ${c}`),
    ];
    sections.push(lines.join("\n"));
  });
  return sections.join("\n\n");
}
