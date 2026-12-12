import type { Frame, Workspace } from "#framebook/core/model";
import type { SaveOptions, SaveResult } from "./native";
import { absolute, checkOutput, checkPNGOutput, requireNative, suffix } from "./paths";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { readImageFrame, verifyAssets } from "./assets";
import { readNative, writeNative } from "./native";
import nodePath from "node:path";
import { randomUUID } from "node:crypto";
import { readLegacy } from "./legacy";
import { renderPNG } from "./png";
import { withWorkspaceLock } from "./lock";

const firstPosition = 1;
const singleCapture = 1;

const importFrame = async (input: string): Promise<Frame> => {
  const path = absolute(input);
  if (suffix(path) === ".png") {
    return readImageFrame(path);
  }
  if (suffix(path) === ".swiftuicanvas") {
    const frames = await readLegacy(path);
    if (frames.length === singleCapture) { return { ...frames[0], id: randomUUID() }; }
    throw new Error("Open the workspace to import all its frames, or select a single capture.");
  }
  throw new Error("Choose a PNG or a single .swiftuicanvas capture.");
};

interface OpenWorkspace {
  workspace: Workspace;
  revision: string | null;
}

const openWorkspaceWithRevision = async (input: string): Promise<OpenWorkspace> => {
  const path = absolute(input);
  switch (suffix(path)) {
    case ".framebook": {
      return withWorkspaceLock(path, async () => readNative(path));
    }
    case ".swiftuicanvas": {
      // oxlint-disable-next-line unicorn/no-null -- Imported captures have no stored revision.
      return { revision: null, workspace: await readLegacy(path) };
    }
    case ".png": {
      // oxlint-disable-next-line unicorn/no-null -- Imported images have no stored revision.
      return { revision: null, workspace: [await importFrame(path)] };
    }
    default: {
      throw new Error("Choose a .framebook workspace, a .swiftuicanvas package, or a PNG.");
    }
  }
};

const openWorkspace = async (path: string): Promise<Workspace> => {
  const { workspace } = await openWorkspaceWithRevision(path);
  return workspace;
};

const saveWorkspaceWithRevision = async (
  input: string,
  workspace: readonly Frame[],
  options: Readonly<SaveOptions> = {},
): Promise<SaveResult> => {
  const path = absolute(input);
  requireNative(path);
  await checkOutput(path);
  await mkdir(nodePath.dirname(path), { recursive: true });
  return withWorkspaceLock(path, async () => writeNative(path, workspace, options));
};

const saveWorkspace = async (
  path: string,
  workspace: readonly Frame[],
  options: Readonly<SaveOptions> = {},
): Promise<string[]> => {
  const { paths } = await saveWorkspaceWithRevision(path, workspace, options);
  return paths;
};

const editWorkspace = async <Value>(
  input: string,
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The edit callback modifies the locked workspace before saving.
  edit: (workspace: Workspace) => Value | Promise<Value>,
): Promise<{ result: Value; paths: string[]; workspace: Workspace }> => {
  const path = absolute(input);
  requireNative(path);
  await checkOutput(path);
  return withWorkspaceLock(path, async () => {
    const { workspace } = await readNative(path);
    const result = await edit(workspace);
    const { paths } = await writeNative(path, workspace, {});
    return { paths, result, workspace };
  });
};

const writePNG = async (path: string, frame: Frame): Promise<void> => {
  await mkdir(nodePath.dirname(path), { recursive: true });
  const stage = nodePath.join(nodePath.dirname(path), `.framebook-export-${randomUUID()}`);
  try {
    await writeFile(stage, await renderPNG(frame), { flag: "wx" });
    await rename(stage, path);
  } finally {
    await rm(stage, { force: true });
  }
};

const exportFrame = async (frame: Frame, output: string, workspacePath?: string): Promise<string> => {
  const path = absolute(output);
  await checkPNGOutput(path, workspacePath);
  await verifyAssets(frame);
  await writePNG(path, frame);
  return path;
};

const exportPrompt = (frames: readonly Frame[], paths: readonly string[]): string => {
  if (frames.length !== paths.length) { throw new Error("Each exported frame needs a path."); }
  const sections = [
    `Here are ${frames.length} keyframes of a sequence the user is intended to experience:`,
  ];
  for (const [index, frame] of frames.entries()) {
    const comments = frame.comments.split(/\r\n|\r|\n/u).map(line => line.trim()).filter(Boolean);
    const lines = [
      `${index + firstPosition}. ${absolute(paths[index])}`,
      ...comments.map((comment, position) => `   ${position + firstPosition}. ${comment}`),
    ];
    sections.push(lines.join("\n"));
  }
  return sections.join("\n\n");
};

export {
  editWorkspace, exportFrame, exportPrompt, importFrame, openWorkspace, openWorkspaceWithRevision,
  saveWorkspace, saveWorkspaceWithRevision,
};
