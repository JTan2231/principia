import { MenuButton } from "./menu-button";
import type { MenuItem } from "./menu-button";
import React from "react";

interface MenuSpec {
  readonly x: number;
  readonly y: number;
  readonly items: readonly MenuItem[];
  readonly label: string;
}

const position = (anchor: number, space: number): string => {
  const startMargin = 4;
  const endMargin = 6;
  return `${Math.max(startMargin, Math.min(anchor, space - endMargin))}px`;
};

const buttonsSelector = "button:enabled";
const focusDirection = (key: string): number => {
  const step = 1;
  if (key === "ArrowUp") { return -step; }
  return step;
};

const moveFocus = (event: React.KeyboardEvent<HTMLDivElement>): void => {
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(buttonsSelector)];
  if (buttons.length === 0 || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) { return; }
  event.preventDefault();
  const unfocused = -1;
  let index = unfocused;
  if (document.activeElement instanceof HTMLButtonElement) { index = buttons.indexOf(document.activeElement); }
  buttons[(index + focusDirection(event.key) + buttons.length) % buttons.length].focus();
};

const PopupMenu = ({ menu, close }: {
  readonly menu: MenuSpec;
  readonly close: () => void;
}): React.ReactElement => {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) { throw new Error("Missing Framebook menu."); }
    element.style.top = position(menu.y, globalThis.innerHeight - element.offsetHeight);
    element.style.left = position(menu.x, globalThis.innerWidth - element.offsetWidth);
    element.querySelector<HTMLButtonElement>(buttonsSelector)?.focus();
    const dismiss = (event: { readonly target: unknown }): void => {
      if (!(event.target instanceof Node) || !element.contains(event.target)) { close(); }
    };
    globalThis.addEventListener("pointerdown", dismiss, true);
    globalThis.addEventListener("resize", close);
    return (): void => {
      globalThis.removeEventListener("pointerdown", dismiss, true);
      globalThis.removeEventListener("resize", close);
    };
  }, [menu, close]);
  const onKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" || event.key === "Tab") { close(); }
    else { moveFocus(event); }
  }, [close]);
  return <div className="popup" role="menu" tabIndex={-1} aria-label={menu.label} ref={ref} onKeyDown={onKeyDown}>
    {menu.items.map(item => <MenuButton key={item.label} item={item} close={close} />)}
  </div>;
};

export { type MenuSpec, PopupMenu };
