import { Icon, PopupMenu } from "./controls";
import { absent, useWorkspace } from "./workspace";
import { Dialogs } from "./dialogs";
import type { Editor } from "./workspace";
import type { EditorHost } from "#framebook/shared/editor-host";
import { EditorPanels } from "./editor-panels";
import type { MenuSpec } from "./controls";
import React from "react";
import { Toolbar } from "./toolbar";
import { useClipboard } from "./clipboard";
import { useFiles } from "./files";
import { useMenus } from "./menus";
import { useView } from "./view";

const unsaved = "Unsaved changes";
const statusBar = ({ status, dirty }: Editor, busy: boolean): React.ReactElement => {
  let message = status;
  if (busy) { message = "Working…"; }
  return <output className="status">
    <Icon name="check" size={14} />
    <span>{message}</span>
    <span className="spacer" />
    {dirty && <span>{unsaved}</span>}
  </output>;
};

const App = ({ host }: { readonly host: Readonly<EditorHost> }): React.ReactElement => {
  const editor = useWorkspace();
  const view = useView(editor);
  const [menu, setMenu] = React.useState<MenuSpec | null>(absent);
  const closeMenu = React.useCallback(() => { setMenu(absent); }, []);
  const files = useFiles({ closeMenu, editor, fitNext: view.fitNext, host });
  const clipboard = useClipboard(editor, host, files);
  const menus = useMenus({ clipboard, closeMenu, editor, files, host });
  const main = <main className="app" inert={files.busy}>
    <Toolbar editor={editor} files={files} menus={menus} show={setMenu} />
    <EditorPanels editor={editor} files={files} clipboard={clipboard} menus={menus} show={setMenu} view={view} />
    {statusBar(editor, files.busy)}
  </main>;
  return <>
    {main}
    {menu && !files.busy && <PopupMenu menu={menu} close={closeMenu} />}
    <Dialogs editor={editor} files={files} clipboard={clipboard} />
  </>;
};

export { App };
