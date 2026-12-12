import type { ChatType } from "#src/shared/rpc";
import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import React from "react";
import { SplitPicker } from "./split-picker";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { tabTypes } from "./tab-types";

const chatTypes: readonly ChatType[] = ["chat", "ashtray", "ashtray-observation"];
const chatTypeOptions = chatTypes.map(value => ({ label: tabTypes[value].label, value }));

const WorkspaceSettings = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { actions, conversation, feeds, settings } = workspace;
  const { projectId, project } = feeds;
  const { isNewChat, sendingDraft } = conversation;
  const { canChooseChatType, newChatDefaults, newChatType, updateChatSettings } = settings;
  const chooseChatType = React.useCallback((type: ChatType) => { updateChatSettings({ type }); }, [updateChatSettings]);

  const chatProject = !isNewChat && hasText(projectId) && <span className="chat-project" title={project?.path}>
    <Icon name="folder" size={15} />
    <span>{project && <span className="visually-hidden">{labels.projectFolder}</span>}{project?.name ?? "Project folder"}</span>
  </span>;
  return <>
    {chatProject}
    {isNewChat && canChooseChatType && <SplitPicker id="composer-chat-type" label={labels.chatType} options={chatTypeOptions}
      value={newChatType} disabled={actions.busy || sendingDraft || !newChatDefaults} onChange={chooseChatType} />}
  </>;
};

export { WorkspaceSettings };
