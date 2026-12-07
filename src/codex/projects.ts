import { access, constants, realpath, stat } from "node:fs/promises";
import type { CodexTransport } from "./transport";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ProjectFolder } from "#src/shared/rpc";
import type { Project as ProjectPayload } from "./generated/v2/Project";
import { pages } from "./pages";
import pathTools from "node:path";

type Project = DeepReadonly<ProjectPayload>;

const PAGE_SIZE = 25;
const REQUIRED_ROOTS = 1;

const projectFolder = (project: Project): ProjectFolder | undefined => {
  const root = project.roots.at(0);
  if (project.roots.length === REQUIRED_ROOTS && root && pathTools.isAbsolute(root.path)) {
    return { id: project.id, name: project.name, path: root.path };
  }
  // oxlint-disable-next-line eslint/no-undefined -- A project without one local root has no folder mapping.
  return undefined;
};

const unavailableFolder = (path: string): Error =>
  new Error(`Project folder unavailable: ${path}. Restore access to the folder and try again.`);

const resolveDirectory = async (path: string): Promise<string> => {
  try {
    if (!pathTools.isAbsolute(path)) {
      throw new Error("Project folder path is relative.");
    }
    const resolved = await realpath(path);
    const info = await stat(resolved);
    if (!info.isDirectory()) {
      throw new Error("Project folder path is not a directory.");
    }
    await Promise.all([access(resolved, constants.R_OK), access(resolved, constants.X_OK)]);
    return resolved;
  } catch {
    throw unavailableFolder(path);
  }
};

const verifyProjectCwd = (actual: string, folder: DeepReadonly<ProjectFolder>): void => {
  if (actual !== folder.path) {
    throw new Error(`Codex could not use the chat’s project folder: ${folder.path}.`);
  }
};

const verifyThreadFolder = (
  { cwd, projectId }: Readonly<{ cwd: string; projectId: string | null }>,
  folder: DeepReadonly<ProjectFolder> | undefined,
  mismatch: string,
): void => {
  if (folder) {
    verifyProjectCwd(cwd, folder);
    if (projectId !== folder.id) {
      throw new Error(mismatch);
    }
  }
};

const checkProjectPath = async (path: string): Promise<void> => {
  if ((await resolveDirectory(path)) !== path) {
    throw unavailableFolder(path);
  }
};

class CodexProjects {
  private readonly transport: Readonly<Pick<CodexTransport, "request">>;

  public constructor(transport: Readonly<Pick<CodexTransport, "request">>) {
    this.transport = transport;
  }

  public async listProjects(): Promise<ProjectFolder[]> {
    const projects: ProjectFolder[] = [];
    const catalog = pages(
      async (cursor) => this.transport.request("project/list", { cursor, limit: PAGE_SIZE }),
      "project catalog",
    );
    for await (const data of catalog) {
      for (const project of data) {
        const folder = projectFolder(project);
        if (folder) {
          projects.push(folder);
        }
      }
    }
    return projects;
  }

  public async addProjectFolder(path: string): Promise<ProjectFolder> {
    const directory = await resolveDirectory(path);
    const projects = await this.listProjects();
    const existing = projects.find((project: Readonly<ProjectFolder>) => project.path === directory);
    if (existing) {
      return existing;
    }
    const { project } = await this.transport.request("project/create", {
      idempotencyKey: crypto.randomUUID(),
      name: pathTools.basename(directory) || directory,
      roots: [{ path: directory }],
    });
    const folder = projectFolder(project);
    if (!folder || folder.path !== directory) {
      throw new Error("Codex returned an invalid project folder.");
    }
    return folder;
  }

  public async requireFolder(projectId: string): Promise<ProjectFolder> {
    const { project } = await this.transport.request("project/read", { projectId });
    const folder = projectFolder(project);
    if (!folder) {
      throw new Error("This project needs one local folder before you can use it in a chat.");
    }
    await checkProjectPath(folder.path);
    return folder;
  }
}

export { CodexProjects, checkProjectPath, resolveDirectory, verifyProjectCwd, verifyThreadFolder };
