import React from "react";
import { SidebarAccount } from "./sidebar-account";
import type { SidebarProps } from "./chat-sidebar-types";
import { SidebarQuota } from "./sidebar-quota";

const SidebarFooter = ({
  account,
}: Pick<SidebarProps, "account">): React.ReactNode => {
  const { connection, desktop } = account;
  const showQuota = desktop && connection.ready && connection.signedIn;
  return (
    <div className="sidebar-footer">
      <SidebarAccount account={account} />
      {showQuota && <SidebarQuota quota={connection.appState.quota} />}
    </div>
  );
};

export { SidebarFooter };
