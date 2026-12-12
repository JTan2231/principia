import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import type { EditorCommand } from "../shared/editorHost";

const paths = {
  frame: "M4 5h16v14H4z M4 9h16",
  add: "M4 5h16v14H4z M12 9v6 M9 12h6",
  folder: "M3 7V5h6l2 2h10v12H3z",
  save: "M12 3v11 M8 10l4 4 4-4 M4 14v5h16v-5",
  exports: "M4 7h6l2 2h8v11H4z M15 3h6v6 M21 3l-8 8",
  stack: "m3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  pen: "m5 15-1 5 5-1L20 8l-4-4z M13 7l4 4",
  bounds: "M8 4H4v4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4",
  original: "M3 5h18v14H3z M12 5v14 M15 8l3 3 M15 12l3 3",
  undo: "M9 5 4 10l5 5 M4 10h9c4 0 7 2 7 7",
  redo: "m15 5 5 5-5 5 M20 10h-9c-4 0-7 2-7 7",
  minus: "M5 12h14",
  plus: "M5 12h14 M12 5v14",
  fit: "M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M8 8h8v8H8z",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  grip: "M8 6h.01 M8 12h.01 M8 18h.01 M15 6h.01 M15 12h.01 M15 18h.01",
  eye: "M2 12q10-14 20 0-10 14-20 0z M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0",
  hidden: "m3 3 18 18 M10 5q7-1 12 7l-3 3 M6 7l-4 5q8 10 16 4",
  lock: "M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3",
  item: "M6 6h12v12H6z",
  find: "M16 16l5 5 M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0",
  inspect: "m6 4 12 10-7 1-3 6z",
  check: "M21 12a9 9 0 1 1-5-8 M7 11l4 4 9-10",
  chevron: "m8 10 4 4 4-4",
  copy: "M8 8h12v13H8z M16 5V3H3v13h2",
  left: "m14 6-6 6 6 6",
  right: "m10 6 6 6-6 6",
  close: "m6 6 12 12 M18 6 6 18",
} as const;

export type IconName = keyof typeof paths;
export function Icon({ name, size = 16 }: { name: IconName; size?: number }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" || name === "grip" ? 3.5 : 1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function Tool({
  name,
  label,
  text,
  action,
  active,
  disabled,
  primary,
}: {
  name: IconName;
  label: string;
  text?: string;
  action: () => void;
  active?: boolean;
  disabled?: boolean;
  primary?: boolean;
}): ReactElement {
  return (
    <button
      type="button"
      className={"tool" + (active ? " active" : "") + (primary ? " primary" : "")}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={action}
      disabled={disabled}
    >
      <Icon name={name} />
      {text && <span>{text}</span>}
    </button>
  );
}

export interface MenuItem {
  command?: EditorCommand;
  label: string;
  action: () => void;
  shortcut?: string;
  disabled?: boolean;
}
export interface MenuSpec {
  x: number;
  y: number;
  items: MenuItem[];
  label: string;
}
export function PopupMenu({ menu, close }: { menu: MenuSpec; close: () => void }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.top = Math.max(4, Math.min(menu.y, innerHeight - el.offsetHeight - 6)) + "px";
    el.style.left = Math.max(4, Math.min(menu.x, innerWidth - el.offsetWidth - 6)) + "px";
    el.querySelector<HTMLButtonElement>("button:enabled")?.focus();
    const dismiss = (event: PointerEvent): void => {
      if (!el.contains(event.target as Node)) close();
    };
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("resize", close);
    };
  }, [menu, close]);
  return (
    <div
      className="popup"
      role="menu"
      aria-label={menu.label}
      ref={ref}
      style={{ left: menu.x, top: menu.y }}
      onKeyDown={(e) => {
        if (e.key === "Escape" || e.key === "Tab") {
          close();
          return;
        }
        const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? [])];
        if (buttons.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          buttons[
            (buttons.indexOf(document.activeElement as HTMLButtonElement) +
              (e.key === "ArrowDown" ? 1 : -1) +
              buttons.length) %
              buttons.length
          ].focus();
        }
      }}
    >
      {menu.items.map((item) => (
        <button
          type="button"
          role="menuitem"
          key={item.label}
          disabled={item.disabled}
          onClick={() => {
            close();
            item.action();
          }}
        >
          {item.label}
          <kbd>{item.shortcut}</kbd>
        </button>
      ))}
    </div>
  );
}

export function Modal({
  title,
  children,
  cancel,
}: {
  title: string;
  children: ReactNode;
  cancel: () => void;
}): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

export function CommitField({
  value,
  label,
  onCommit,
  numeric,
  disabled,
  onFocus,
}: {
  value: string;
  label: string;
  onCommit: (s: string) => void;
  numeric?: boolean;
  disabled?: boolean;
  onFocus?: () => void;
}): ReactElement {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      value={draft}
      aria-label={label}
      type={numeric ? "number" : "text"}
      step={numeric ? "any" : undefined}
      onFocus={onFocus}
      disabled={disabled}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft.trim() && draft !== value && (!numeric || Number.isFinite(Number(draft))))
          onCommit(draft);
        else setDraft(value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.currentTarget.value = value;
          setDraft(value);
        }
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
