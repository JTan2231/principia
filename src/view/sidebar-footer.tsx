import { useAccount, useDesktop } from "#devices/view";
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
  const account = useAccount(connection);
  const { appState, ready } = account;
  const desktop = useDesktop();
  if (!desktop) { return <div className="sidebar-footer"><span>{statusText}</span></div>; }
  const quota = ready && appState.account === "signedIn" && <SidebarQuota quota={appState.quota} />;
  return (
    <div className="sidebar-footer">
      <SidebarAccount
        connection={account}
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
