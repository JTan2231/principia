import type { OpenDocument, SaveResult } from "#framebook/shared/editor-host";
import { destination, source } from "./framebook-dialogs";
import { directory, exists } from "#framebook/io/files";
import { exportFrame, exportPrompt, importFrame, openWorkspaceWithRevision, saveWorkspaceWithRevision } from "#framebook/io/index";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Frame } from "#framebook/core/model";
import type { SaveOptions } from "#framebook/io/native";
import { Utils } from "electrobun/main";
import { lstat } from "node:fs/promises";
import nodePath from "node:path";
import { validateFrame } from "#framebook/core/model";

const checkedFrame = (input: DeepReadonly<Frame>): Frame => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Framebook validates the snapshot and only reads it.
  const frame = input as Frame;
  validateFrame(frame);
  return frame;
};

const checkedFrames = (input: DeepReadonly<Frame[]>): Frame[] => {
  if (!Array.isArray(input)) { throw new TypeError("Select a valid Framebook workspace."); }
  return input.map((frame: DeepReadonly<Frame>) => checkedFrame(frame));
};

interface Workspace {
  readonly path: string;
  readonly revision: string;
}

// Save As can reach the open package through another spelling or a symlinked parent directory.
const samePackage = async (first: string, second: string): Promise<boolean> => {
  if (first === second) { return true; }
  if (!(await exists(second)) || !(await exists(first))) { return false; }
  const [current, target] = await Promise.all([lstat(first, { bigint: true }), lstat(second, { bigint: true })]);
  return current.dev === target.dev && current.ino === target.ino;
};

// Each editor owns its latest revision. The package lock and replacement are shared with standalone Framebook.
class FramebookFiles {
  private active?: Workspace;
  private imported = false;

  public async open(): Promise<OpenDocument | null> {
    const path = await source("framebook,swiftuicanvas");
    // oxlint-disable-next-line unicorn/no-null -- EditorHost uses null for cancellation.
    if (!path) { return null; }
    const { revision, workspace } = await openWorkspaceWithRevision(path);
    this.imported = revision === null;
    if (revision === null) {
      delete this.active;
      // oxlint-disable-next-line unicorn/no-null -- Imported captures have no writable native workspace.
      return { frames: workspace, path: null };
    }
    this.active = { path, revision };
    return { frames: workspace, path };
  }

  public static async add(): Promise<Frame | null> {
    const path = await source("png,swiftuicanvas");
    // oxlint-disable-next-line unicorn/no-null -- EditorHost uses null for cancellation.
    if (!path) { return null; }
    return importFrame(path);
  }

  private async savePath(path: string | null): Promise<string> {
    if (path === null) {
      let name = "Workspace.framebook";
      if (this.active) { name = nodePath.basename(this.active.path); }
      return destination("Save Framebook workspace", name, ".framebook");
    }
    if (!this.active || this.active.path !== path) {
      throw new Error("Open the workspace in this tab before saving it.");
    }
    return this.active.path;
  }

  private async saveOptions(path: string): Promise<SaveOptions> {
    if (this.active && await samePackage(this.active.path, path)) { return { expectedRevision: this.active.revision }; }
    return { createOnly: this.imported };
  }

  public async save(input: DeepReadonly<Frame[]>, requested: string | null): Promise<SaveResult | null> {
    const frames = checkedFrames(input);
    const path = await this.savePath(requested);
    // oxlint-disable-next-line unicorn/no-null -- EditorHost uses null for cancellation.
    if (!path) { return null; }
    const { paths, revision } = await saveWorkspaceWithRevision(path, frames, await this.saveOptions(path));
    this.active = { path, revision };
    this.imported = false;
    return { path, prompt: exportPrompt(frames, paths) };
  }

  public async exportPNG(input: DeepReadonly<Frame>): Promise<string | null> {
    const frame = checkedFrame(input);
    const name = frame.name.replaceAll("/", "-").replaceAll(":", "-");
    const path = await destination("Export selected frame", `${name}.png`, ".png");
    // oxlint-disable-next-line unicorn/no-null -- EditorHost uses null for cancellation.
    if (!path) { return null; }
    const output = await exportFrame(frame, path, this.active?.path);
    return exportPrompt([frame], [output]);
  }

  public async reveal(path: string): Promise<void> {
    if (!this.active || this.active.path !== path) {
      throw new Error("Open the workspace in this tab to reveal its exports.");
    }
    const folder = nodePath.join(this.active.path, "exports");
    await directory(this.active.path);
    await directory(folder);
    if (!Utils.openPath(folder)) { throw new Error("Could not open the exports folder."); }
  }
}

export { FramebookFiles };
