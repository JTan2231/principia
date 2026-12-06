import { Icon } from "./icon";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import { labels } from "./labels";

const SidebarAccount = ({
  connection: { appState, ready, online },
  accountAction,
  anyGenerating,
  busy,
  statusText,
}: Pick<SidebarProps, "connection" | "accountAction" | "anyGenerating" | "busy" | "statusText">): React.ReactNode => {
  let connectionClass = "";
  if (ready && appState.account === "signedIn") {
    connectionClass = "connected";
  }
  const status = (
    <span>
      <i className={`status-dot ${connectionClass}`} />
      {statusText}
    </span>
  );
  const accountLabel = (
    <span className="account-label">
      <strong>{labels.codex}</strong>
      {status}
    </span>
  );
  let accountTitle = statusText;
  if (appState.account === "signedIn" && online) {
    accountTitle = "Codex account";
  }
  return (
    <button
      className="account-button"
      type="button"
      onClick={accountAction}
      aria-label={accountTitle}
      disabled={appState.connection === "connecting" || busy || (ready && anyGenerating)}
    >
      <span className="account-icon">
        <Icon name="account" size={17} />
      </span>
      {accountLabel}
      <Icon name="chevron" size={15} />
    </button>
  );
};

export { SidebarAccount };
