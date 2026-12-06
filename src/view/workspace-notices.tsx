import { ApprovalNotice } from "./approval-notice";
import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const WorkspaceNotices = ({ workspace }: { readonly workspace: ChatWorkspace }) : React.ReactNode  => {
  const { actions, connection, delivery, navigation, settings } = workspace;
const { actionError, setActionError } = actions;
const { selectedId } = navigation;
const { defaultsError, retryDefaults } = settings;
const responseError = hasText(selectedId) ? delivery.responseErrors.get(selectedId) : undefined;
const blockingNotice = actionError ?? responseError ?? connection.appState.error;
  return <>
    {hasText(blockingNotice) && <div className="workspace-notice" role="alert">
      <Icon name="alert" size={18} />
      <span>{blockingNotice}</span>
      {Boolean(actionError ?? responseError) && <button type="button" className="icon-button"
        aria-label="Dismiss error" onClick={() => {
          if (hasText(actionError)) {setActionError(null);}
          else if (hasText(selectedId)) {delivery.setResponseError(selectedId);}
        }}>
        <Icon name="close" size={16} />
      </button>}
    </div>}
    {hasText(defaultsError) && <div className="workspace-notice" role="alert">
      <Icon name="alert" size={18} />
      <span>{defaultsError}</span>
      <button type="button" className="text-button" onClick={retryDefaults}>{labels.retry}</button>
    </div>}
    <ApprovalNotice workspace={workspace} />
  </>;
};

export { WorkspaceNotices };
