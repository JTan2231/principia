import type { CodexAccount } from "./use-codex-account";
import React from "react";

const AccountStatus = ({ account }: { readonly account: CodexAccount }): React.ReactNode => {
  let dot = "status-dot";
  if (account.connection.ready && account.connection.signedIn) { dot += " connected"; }
  return <span className="account-status">
    <i className={dot} />
    {account.status}
  </span>;
};

export { AccountStatus };
