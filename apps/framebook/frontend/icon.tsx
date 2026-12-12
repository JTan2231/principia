import type React from "react";

const paths = {
  add: "M4 5h16v14H4z M12 9v6 M9 12h6",
  bounds: "M8 4H4v4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4",
  check: "M21 12a9 9 0 1 1-5-8 M7 11l4 4 9-10",
  chevron: "m8 10 4 4 4-4",
  close: "m6 6 12 12 M18 6 6 18",
  copy: "M8 8h12v13H8z M16 5V3H3v13h2",
  exports: "M4 7h6l2 2h8v11H4z M15 3h6v6 M21 3l-8 8",
  eye: "M2 12q10-14 20 0-10 14-20 0z M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0",
  find: "M16 16l5 5 M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0",
  fit: "M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M8 8h8v8H8z",
  folder: "M3 7V5h6l2 2h10v12H3z",
  frame: "M4 5h16v14H4z M4 9h16",
  grip: "M8 6h.01 M8 12h.01 M8 18h.01 M15 6h.01 M15 12h.01 M15 18h.01",
  hidden: "m3 3 18 18 M10 5q7-1 12 7l-3 3 M6 7l-4 5q8 10 16 4",
  inspect: "m6 4 12 10-7 1-3 6z",
  item: "M6 6h12v12H6z",
  left: "m14 6-6 6 6 6",
  lock: "M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3",
  minus: "M5 12h14",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  original: "M3 5h18v14H3z M12 5v14 M15 8l3 3 M15 12l3 3",
  pen: "m5 15-1 5 5-1L20 8l-4-4z M13 7l4 4",
  plus: "M5 12h14 M12 5v14",
  redo: "m15 5 5 5-5 5 M20 10h-9c-4 0-7 2-7 7",
  right: "m10 6 6 6-6 6",
  save: "M12 3v11 M8 10l4 4 4-4 M4 14v5h16v-5",
  stack: "m3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  undo: "M9 5 4 10l5 5 M4 10h9c4 0 7 2 7 7",
} as const;

type IconName = keyof typeof paths;
const defaultSize = 16;
const strokeWidth = (name: IconName): number => {
  const dots = 3.5;
  const line = 1.65;
  if (name === "more" || name === "grip") { return dots; }
  return line;
};

const Icon = ({ name, size = defaultSize }: {
  readonly name: IconName;
  readonly size?: number;
}): React.ReactElement =>
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth={strokeWidth(name)}
    strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;

export { Icon, type IconName };
