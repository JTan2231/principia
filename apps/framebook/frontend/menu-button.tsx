import type { EditorCommand } from "#framebook/shared/editor-host";
import React from "react";

interface MenuItem {
  readonly command?: EditorCommand;
  readonly label: string;
  readonly action: () => void;
  readonly shortcut?: string;
  readonly disabled?: boolean;
}

const MenuButton = ({ item, close }: {
  readonly item: MenuItem;
  readonly close: () => void;
}): React.ReactElement => {
  const select = React.useCallback(() => {
    close();
    item.action();
  }, [close, item]);
  return <button type="button" role="menuitem" disabled={item.disabled} onClick={select}>
    {item.label}
    <kbd>{item.shortcut}</kbd>
  </button>;
};

export { MenuButton, type MenuItem };
