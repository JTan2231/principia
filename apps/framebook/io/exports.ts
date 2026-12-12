import { absolute, checkPNGOutput } from "./paths";
import type { Frame } from "#framebook/core/model";
import { directory } from "./files";
import { mkdir } from "node:fs/promises";
import nodePath from "node:path";
import { renderPNG } from "./png";
import { replaceFile } from "#src/filesystem/write";
import { verifyAssets } from "./assets";
import { withWorkspaceLock } from "./lock";

const firstPosition = 1;

const workspaceExports = async (path: string): Promise<string> =>
  withWorkspaceLock(path, async () => {
    const folder = nodePath.join(path, "exports");
    await directory(path);
    await directory(folder);
    return folder;
  });

const exportFrame = async (frame: Frame, output: string, workspacePath?: string): Promise<string> => {
  const path = absolute(output);
  await checkPNGOutput(path, workspacePath);
  await verifyAssets(frame);
  await mkdir(nodePath.dirname(path), { recursive: true });
  await replaceFile(path, await renderPNG(frame), { verify: async () => checkPNGOutput(path, workspacePath) });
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

export { exportFrame, exportPrompt, workspaceExports };
