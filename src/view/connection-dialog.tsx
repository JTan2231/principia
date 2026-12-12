import { AccountControls } from "./account-controls";
import { AppDialog } from "./app-dialog";
import React from "react";
import { WorkOn } from "#devices/view";
import { labels } from "./labels";

const ConnectionDialog = ({ workspace, account, accountAction }: React.ComponentProps<typeof AccountControls>): React.ReactNode => {
  const { close } = account;
  const { kind } = workspace.navigation.view;
  const hasTarget = kind !== "framebook" && kind !== "telete";
  const target = <section>
    <h3>{labels.targetDevice}</h3>
    {hasTarget && <WorkOn workspace={workspace} />}
    {!hasTarget && <p>{labels.newTabDevice}</p>}
  </section>;
  return <AppDialog title={labels.codexAndDevice} onCancel={close} busy={false}>
    <div className="dialog-body connection-settings">
      <AccountControls workspace={workspace} account={account} accountAction={accountAction} />
      {target}
    </div>
  </AppDialog>;
};

export { ConnectionDialog };
