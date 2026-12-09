import { Icon } from "./icon";
import React from "react";
import { SidebarAccount } from "./sidebar-account";
import type { SidebarProps } from "./chat-sidebar-types";
import { SidebarQuota } from "./sidebar-quota";
import { labels } from "./labels";

const SidebarFooter = ({
  connection,
  openGuidelines,
  busy,
  anyGenerating,
  statusText,
  accountAction,
}: Pick<
  SidebarProps,
  "connection" | "openGuidelines" | "busy" | "anyGenerating" | "statusText" | "accountAction"
>): React.ReactNode => {
  const chatLink = (
    <button type="button" className="chat-link sidebar-guidelines" aria-haspopup="dialog" onClick={openGuidelines}>
      <Icon name="matrix" size={17} />
      {labels.ashtrayGuidelines}
    </button>
  );
  const { appState, ready } = connection;
  const quota = ready && appState.account === "signedIn" && <SidebarQuota quota={appState.quota} />;
  return (
    <div className="sidebar-footer">
      {chatLink}
      <SidebarAccount
        connection={connection}
        accountAction={accountAction}
        anyGenerating={anyGenerating}
        busy={busy}
        statusText={statusText}
      />
      {quota}
    </div>
  );
};

export { SidebarFooter };
