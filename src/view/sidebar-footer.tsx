import React from "react";
import { SidebarAccount } from "./sidebar-account";
import type { SidebarProps } from "./chat-sidebar-types";
import { SidebarQuota } from "./sidebar-quota";

const SidebarFooter = ({
  connection,
  busy,
  anyGenerating,
  statusText,
  accountAction,
}: Pick<
  SidebarProps,
  "connection" | "busy" | "anyGenerating" | "statusText" | "accountAction"
>): React.ReactNode => {
  const { appState, ready } = connection;
  const quota = ready && appState.account === "signedIn" && <SidebarQuota quota={appState.quota} />;
  return (
    <div className="sidebar-footer">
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
