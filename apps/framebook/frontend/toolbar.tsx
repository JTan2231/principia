import type { MenuItem, MenuSpec } from "./controls";
import type { Editor } from "./workspace";
import type { Files } from "./files";
import type { Menus } from "./menus";
import React from "react";
import { Tool } from "./controls";
import { absent } from "./workspace";

interface ToolbarProps {
  readonly editor: Editor;
  readonly files: Files;
  readonly menus: Menus;
  readonly show: (menu: MenuSpec) => void;
}

const name = "Framebook";
const indicator = " •";
const oneFrame = 1;
const menuGap = 5;
const labels = ["File", "Edit", "Frame"] as const;

const brand = ({ frames, dirty }: Editor): React.ReactElement => {
  let unit = "frames";
  if (frames.length === oneFrame) { unit = "frame"; }
  const text = <div>
    <h1>{name}</h1>
    <small>{`${frames.length} ${unit}`}{dirty && indicator}</small>
  </div>;
  return <div className="brand">
    <span className="brand-mark"><i /><b /></span>
    {text}
  </div>;
};

const menuItems = ({ editor, menus }: ToolbarProps, label: string): MenuItem[] => {
  if (label === "File") { return menus.fileActions(); }
  if (label === "Edit") { return menus.editActions(); }
  return menus.frameActions(editor.frame);
};

const Toolbar = (props: ToolbarProps): React.ReactElement => {
  const { editor, files } = props;
  const { dirty } = editor;
  React.useEffect(() => {
    let title = name;
    if (dirty) { title += indicator; }
    document.title = title;
  }, [dirty]);
  const show = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const { left, bottom } = button.getBoundingClientRect();
    const label = button.value;
    props.show({ items: menuItems(props, label), label, x: left, y: bottom + menuGap });
  }, [props]);
  const menu = <nav className="main-menu" aria-label="Application menu">
    {labels.map(label => <button type="button" key={label} value={label} aria-haspopup="menu" onClick={show}>
      {label}
    </button>)}
  </nav>;
  const actions = <div className="toolbar-actions">
    <Tool name="add" label="Add frame" text="Add frame" action={files.add} primary />
    <span className="divider" />
    <Tool name="folder" label="Open workspace" text="Open" action={files.open} />
    <Tool name="save" label="Save workspace" text="Save" action={files.save} />
    <Tool name="exports" label="Reveal exports" text="Reveal exports" disabled={files.path === absent}
      action={files.reveal} />
  </div>;
  return <header className="app-toolbar">{brand(editor)}{menu}{actions}</header>;
};

export { Toolbar };
