import type { ChatWorkspace } from "./use-chat-workspace";
import { ComposerForm } from "./composer-form";
import { ComposerSignIn } from "./composer-sign-in";
import React from "react";
import { labels } from "./labels";

const ChatComposer = ({
  workspace,
  accountAction,
  statusText,
}: {
  readonly workspace: ChatWorkspace;
  readonly accountAction: () => void;
  readonly statusText: string;
}): React.ReactNode => {
  const { actions, connection, conversation, viewport } = workspace;
  const { jumpToLatest } = viewport;
  if (!conversation.showComposer) {
    return false;
  }
  const showSignIn = !conversation.canCompose && connection.ready && !connection.signedIn;
  return (
    <div className="composer-area">
      {!viewport.following && conversation.isTranscript && (
        <button className="jump-button text-button" type="button" onClick={jumpToLatest}>
          {labels.jumpToLatest}
        </button>
      )}
      {showSignIn && (
        <ComposerSignIn
          signingIn={connection.signingIn}
          disabled={actions.busy || conversation.generating}
          accountAction={accountAction}
          statusText={statusText}
        />
      )}
      {!showSignIn && <ComposerForm key={workspace.navigation.activeTabId} workspace={workspace} />}
    </div>
  );
};
export { ChatComposer };
