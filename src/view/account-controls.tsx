import { AccountStatus } from "./account-status";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { CodexAccount } from "./use-codex-account";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

interface ConnectionProps {
  readonly workspace: ChatWorkspace;
  readonly account: CodexAccount;
  readonly accountAction: () => void;
}

const AccountControls = ({ workspace, account, accountAction }: ConnectionProps): React.ReactNode => {
  const { action, close, connection: { appState, ready, signedIn, online }, desktop } = account;
  const disabled = workspace.actions.busy || (ready && workspace.conversation.anyGenerating);
  const [requested, setRequested] = React.useState(false);
  const handleAction = React.useCallback(() => {
    if (ready && signedIn) { close(); }
    else { setRequested(true); }
    accountAction();
  }, [accountAction, close, ready, signedIn]);
  let { error } = appState;
  if (requested && hasText(workspace.actions.actionError)) { error = workspace.actions.actionError; }
  const button = (desktop || !online) && hasText(action) && <button type="button" className="secondary-button"
    disabled={disabled} onClick={handleAction}>{action}</button>;
  const controls = <div className="connection-controls">
    <output><AccountStatus account={account} /></output>
    {button}
  </div>;
  return <section>
    <h3>{labels.codexConnection}</h3>
    {controls}
    {!desktop && <p>{labels.manageHostSignIn}</p>}
    {hasText(error) && <p className="dialog-error" role="alert">{error}</p>}
  </section>;
};

export { AccountControls };
