import type React from "react";

type IconName = "brand" | "play" | "plus" | "message" | "matrix" | "chevron" | "more" | "eye" | "framebook" |
  "history" | "monitor" | "edit" | "trash" | "arrow-up" | "stop" | "branch" | "revert" |
  "regenerate" | "sidebar" | "close" | "account" | "alert" | "folder" | "settings" | "copy" |
  "clock" | "gear" | "check" | "circle-check" | "shield-check" | "link";

const iconPaths: Record<IconName, React.ReactNode> = {
  account: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20v-1a7 7 0 0 1 14 0v1" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5M12 16h.01" /></>,
  "arrow-up": <path d="M12 19V5m-6 6 6-6 6 6" />,
  branch: <><circle cx="7" cy="5" r="2" /><circle cx="7" cy="19" r="2" /><circle cx="17" cy="6" r="2" /><path d="M7 7v10m10-9c0 4-4 6-10 6" /></>,
  brand: <><path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4m0-13.4L5.3 18.7" /><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" /></>,
  check: <path d="m4 12 5 5L20 6" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  "circle-check": <><circle cx="12" cy="12" r="9" /><path d="m7.5 12 3 3 6-6" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 6v6l3.5 2" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  edit: <path d="m14.5 5.5 4 4M5 19l4.5-1 10-10a2.8 2.8 0 0 0-4-4l-10 10L5 19Z" />,
  eye: <><path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  folder: <path d="M4 18V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" />,
  framebook: <><rect x="3" y="7" width="15" height="14" rx="2" /><path d="M7 4h12a2 2 0 0 1 2 2v11M3 18l5-5 4 4 2-2 4 4" /><circle cx="13.5" cy="11" r="1" /></>,
  gear: <><path d="m10 3-.6 2.3-1.7 1-2.3-.6-2 3.5 1.7 1.7v2.2l-1.7 1.7 2 3.5 2.3-.6 1.7 1L10 21h4l.6-2.3 1.7-1 2.3.6 2-3.5-1.7-1.7v-2.2l1.7-1.7-2-3.5-2.3.6-1.7-1L14 3z" /><circle cx="12" cy="12" r="3" /></>,
  history: <><path d="M3 5v5h5M3.5 10a8.5 8.5 0 1 1 .8 6" /><path d="M12 7v5l3 2" /></>,
  link: <path d="m10 7 3-3a5 5 0 0 1 7 7l-3 3m-3 3-3 3a5 5 0 0 1-7-7l3-3m2 5 6-6" />,
  matrix: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 10h16M10 4v16" /></>,
  message: <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3A7.5 7.5 0 0 1 12.5 4h.5a7 7 0 0 1 7 7z" />,
  monitor: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 17v3m-4 0h8" /></>,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  play: <path d="M6 4v16l14-8z" fill="currentColor" stroke="none" />,
  plus: <path d="M12 5v14M5 12h14" />,
  regenerate: <path d="M20 10a8 8 0 1 0-.9 6.2M20 4v6h-6" />,
  revert: <path d="M8 5 3 10l5 5M3 10h11a6 6 0 0 1 6 6v3" />,
  settings: <><path d="M5 6h14M5 12h14M5 18h14" /><path d="M9 4v4m6 2v4m-6 2v4" strokeWidth="3" /></>,
  "shield-check": <><path d="M12 3 4 6v5c0 5 4 8 8 10 4-2 8-5 8-10V6z" /><path d="m8.5 11.5 2.5 2.5 4.5-5" /></>,
  sidebar: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M10 5v14" /></>,
  stop: <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" />,
  trash: <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />,
};

const defaultIconSize = 18;

const Icon = ({ name, size = defaultIconSize }: { readonly name: IconName; readonly size?: number }): React.ReactNode =>
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    {iconPaths[name]}
  </svg>;

export { type IconName, Icon };
