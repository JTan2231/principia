import { access, constants, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import type { ProjectFolder } from "../shared/rpc";
import type { Project } from "./generated/v2/Project";
import type { CodexTransport } from "./transport";

const PAGE_SIZE = 25;

function projectFolder(project: Project): ProjectFolder | undefined {
  const root = project.roots.at(0);
  if (project.roots.length === 1 && root && isAbsolute(root.path)) {
    return { id: project.id, name: project.name, path: root.path };
  }
  return undefined;
}

export async function resolveDirectory(path: string): Promise<string> {
  try {
    if (!isAbsolute(path)) throw new Error("Project folder path is relative.");
    const resolved = await realpath(path);
    if (!(await stat(resolved)).isDirectory()) throw new Error("Project folder path is not a directory.");
    // oxlint-disable-next-line eslint/no-bitwise -- Request read and search access in one filesystem check.
    await access(resolved, constants.R_OK | constants.X_OK);
    return resolved;
  } catch {
    throw unavailableFolder(path);
  }
}

function unavailableFolder(path: string): Error {
  return new Error(`Project folder unavailable: ${path}. Restore access to the folder and try again.`);
}

export function verifyProjectCwd(actual: string, folder: ProjectFolder): void {
  if (actual !== folder.path) {
    throw new Error(`Codex could not use the chat’s project folder: ${folder.path}.`);
  }
}

export async function checkProjectPath(path: string): Promise<void> {
  if (await resolveDirectory(path) !== path) throw unavailableFolder(path);
}

export class CodexProjects {
  constructor(private readonly transport: CodexTransport) {}

  async listProjects(): Promise<ProjectFolder[]> {
    const projects: ProjectFolder[] = [];
    const visited = new Set<string>();
    let cursor: string | undefined;
    do {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each response supplies the next page cursor.
      const { data, nextCursor } = await this.transport.request("project/list", { cursor, limit: PAGE_SIZE });
      for (const project of data) {
        const folder = projectFolder(project);
        if (folder) projects.push(folder);
      }
      if (!nextCursor) break;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a project catalog cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    return projects;
  }

  async addProjectFolder(path: string): Promise<ProjectFolder> {
    const directory = await resolveDirectory(path);
    const existing = (await this.listProjects()).find(project => project.path === directory);
    if (existing) return existing;
    const { project } = await this.transport.request("project/create", {
      name: basename(directory) || directory,
      roots: [{ path: directory }],
      idempotencyKey: crypto.randomUUID(),
    });
    const folder = projectFolder(project);
    if (!folder || folder.path !== directory) throw new Error("Codex returned an invalid project folder.");
    return folder;
  }

  async requireFolder(projectId: string): Promise<ProjectFolder> {
    const { project } = await this.transport.request("project/read", { projectId });
    const folder = projectFolder(project);
    if (!folder) throw new Error("This project needs one local folder before you can use it in a chat.");
    await checkProjectPath(folder.path);
    return folder;
  }
}
