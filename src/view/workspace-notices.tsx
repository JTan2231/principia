import { ApprovalNotice } from "./approval-notice";
import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

const WorkspaceNotices = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { actions, connection, delivery, discussionSourceId, navigation, settings } = workspace;
  const { actionError, setActionError } = actions;
  const { draftKey } = navigation;
  const handleDismissError = React.useCallback(() => {
    if (hasText(actionError)) { setActionError(""); }
    else { delivery.setResponseError(draftKey); }
  }, [actionError, delivery, draftKey, setActionError]);

  const { defaultsError, retryDefaults } = settings;
  const responseError = delivery.responseErrors.get(draftKey);
  const blockingNotice = [
    actionError, responseError, optionalAttribute(!hasText(discussionSourceId), connection.appState.error ?? ""),
  ].find(message => hasText(message));
  const workspaceNotice = hasText(blockingNotice) && <div className="workspace-notice" role="alert">
    <Icon name="alert" size={18} />
    <span>{blockingNotice}</span>
    {(hasText(actionError) || hasText(responseError)) && <button type="button" className="icon-button"
      aria-label="Dismiss error" onClick={handleDismissError}>
      <Icon name="close" size={16} />
    </button>}
  </div>;
  const workspaceNoticeContent = !hasText(discussionSourceId) && hasText(defaultsError) && <div className="workspace-notice" role="alert">
    <Icon name="alert" size={18} />
    <span>{defaultsError}</span>
    <button type="button" className="text-button" onClick={retryDefaults}>{labels.retry}</button>
  </div>;
  return <>
    {workspaceNotice}
    {workspaceNoticeContent}
    {!hasText(discussionSourceId) && <ApprovalNotice workspace={workspace} />}
  </>;
};

export { WorkspaceNotices };
