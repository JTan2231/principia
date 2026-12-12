import { AccountStatus } from "./account-status";
import { Icon } from "./icon";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import { labels } from "./labels";

const SidebarAccount = ({
  account,
}: Pick<SidebarProps, "account">): React.ReactNode => {
  const { open } = account;
  return (
    <button className="account-button" type="button" onClick={open}
      aria-haspopup="dialog" title={labels.codexAndDevice}>
      <span className="account-icon">
        <Icon name="account" size={17} />
      </span>
      <span className="account-label">
        <strong>{labels.codex}</strong>
        <AccountStatus account={account} />
      </span>
      <Icon name="chevron" size={15} />
    </button>
  );
};

export { SidebarAccount };
