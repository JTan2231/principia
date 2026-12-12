import type { Frame, Workspace } from "#framebook/core/model";
import type { SaveOptions, SaveResult } from "./native";
import { absolute, checkOutput, requireNative, samePackage, suffix } from "./paths";
import { readNative, writeNative } from "./native";
import { mkdir } from "node:fs/promises";
import nodePath from "node:path";
import { randomUUID } from "node:crypto";
import { readImageFrame } from "./assets";
import { readLegacy } from "./legacy";
import { withWorkspaceLock } from "./lock";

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

interface WorkspaceSave extends SaveOptions {
  readonly opened?: { readonly path: string; readonly revision: string };
}

const saveWorkspaceWithRevision = async (
  input: string,
  workspace: readonly Frame[],
  options: Readonly<WorkspaceSave> = {},
): Promise<SaveResult> => {
  const path = absolute(input);
  requireNative(path);
  await checkOutput(path);
  await mkdir(nodePath.dirname(path), { recursive: true });
  return withWorkspaceLock(path, async () => {
    const { opened } = options;
    if (opened && await samePackage(opened.path, path)) {
      return writeNative(path, workspace, { expectedRevision: opened.revision });
    }
    return writeNative(path, workspace, options);
  });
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

export { editWorkspace, importFrame, openWorkspace, openWorkspaceWithRevision, saveWorkspace, saveWorkspaceWithRevision };
export { exportFrame, exportPrompt, workspaceExports } from "./exports";
