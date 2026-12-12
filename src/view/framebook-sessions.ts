import type { EditorAction } from "#src/shared/framebook";

interface Session {
  readonly command: (command: EditorAction["command"]) => void;
  readonly confirm: () => Promise<boolean>;
}

const sessions = new Map<string, Session>();
let checking = false;

const framebookCommand = ({ id, command }: EditorAction): void => { sessions.get(id)?.command(command); };

const registerFramebook = (id: string, session: Session): (() => void) => {
  sessions.set(id, session);
  return () => { sessions.delete(id); };
};

const reviewEditors = async (editors: readonly Session[]): Promise<boolean> => {
  for (const editor of editors) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Show one editor's modal at a time.
    if (!await editor.confirm()) { return false; }
  }
  return true;
};

const lockSidebar = (locked: boolean): void => {
  const sidebar = document.querySelector<HTMLElement>("#workspace-sidebar");
  if (sidebar) { sidebar.inert = locked; }
};

// Keep the visible editor available for its save dialog, and prevent changes to previously reviewed tabs.
const confirmEditors = async (editors: readonly Session[]): Promise<boolean> => {
  if (checking || document.querySelector("dialog[open]")) { return false; }
  checking = true;
  lockSidebar(true);
  try {
    return await reviewEditors(editors);
  } finally {
    checking = false;
    lockSidebar(false);
  }
};

const confirmFramebookClose = async (): Promise<boolean> => {
  if (!await confirmEditors([...sessions.values()])) { return false; }
  const shell = document.querySelector<HTMLElement>(".app-shell");
  if (shell) { shell.inert = true; }
  return true;
};

const closeFramebook = async (id: string, remove: () => void): Promise<void> => {
  const editor = sessions.get(id);
  if (!editor || await confirmEditors([editor])) { remove(); }
};

export { closeFramebook, confirmFramebookClose, framebookCommand, registerFramebook };
