import type { ReactNode } from "react";

type IconName = "brand" | "plus" | "message" | "matrix" | "archive" | "chevron" | "more" |
  "edit" | "trash" | "restore" | "arrow-up" | "stop" | "branch" | "revert" |
  "regenerate" | "sidebar" | "close" | "account" | "alert" | "folder" | "settings";

const iconPaths: Record<IconName, ReactNode> = {
  brand: <><path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4m0-13.4L5.3 18.7"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  message: <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3A7.5 7.5 0 0 1 12.5 4h.5a7 7 0 0 1 7 7z"/>,
  matrix: <><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16"/></>,
  archive: <><rect x="4" y="4" width="16" height="4" rx="1"/><path d="M5.5 8v11h13V8M10 12h4"/></>,
  folder: <path d="M4 18V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  edit: <path d="m14.5 5.5 4 4M5 19l4.5-1 10-10a2.8 2.8 0 0 0-4-4l-10 10L5 19Z"/>,
  trash: <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>,
  restore: <path d="M6 9h12v11H6zM4 5h16v4H4zM9 14h6m-3-2v4"/>,
  "arrow-up": <path d="M12 19V5m-6 6 6-6 6 6"/>,
  stop: <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>,
  branch: <><circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="17" cy="6" r="2"/><path d="M7 7v10m10-9c0 4-4 6-10 6"/></>,
  revert: <path d="M8 5 3 10l5 5M3 10h11a6 6 0 0 1 6 6v3"/>,
  regenerate: <path d="M20 10a8 8 0 1 0-.9 6.2M20 4v6h-6"/>,
  sidebar: <><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M10 5v14"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  account: <><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></>,
  alert: <><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h.01"/></>,
  settings: <><path d="M5 6h14M5 12h14M5 18h14"/><path d="M9 4v4m6 2v4m-6 2v4" strokeWidth="3"/></>,
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    {iconPaths[name]}
  </svg>;
}
