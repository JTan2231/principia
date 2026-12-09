import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import { ModelControls } from "./model-controls";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const chatTypeOptions = [
  { label: "Chat", value: "chat" },
  { label: labels.ashtrayDraft, value: "ashtray" },
  { label: labels.ashtrayObservation, value: "ashtray-observation" },
] as const;

const WorkspaceSettings = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { actions, conversation, feeds, navigation, settings } = workspace;
  const { projectId, project } = feeds;
  const { canCompose, generating, isNewChat, sendingDraft } = conversation;
  const { canChooseChatType, newChatDefaults, newChatType, updateChatSettings } = settings;
  const disabled = actions.busy || generating;

  const chooseChatType = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const choice = chatTypeOptions.find(option => option.value === event.currentTarget.value);
    if (choice) { updateChatSettings({ type: choice.value }); }
  }, [updateChatSettings]);

  const chatProject = !isNewChat && hasText(projectId) && <span className="chat-project" title={project?.path}>
    <Icon name="folder" size={15} />
    <span>{project && <span className="visually-hidden">{labels.projectFolder}</span>}{project?.name ?? "Project folder"}</span>
  </span>;
  const chatTypeContent = isNewChat && canChooseChatType && <fieldset className="chat-type" disabled={actions.busy || sendingDraft || !newChatDefaults}>
    <legend className="visually-hidden">{labels.chatType}</legend>
    {chatTypeOptions.map(({ value, label }) => <label key={value}>
      <input type="radio" name="chat-type" className="visually-hidden" value={value}
        checked={newChatType === value} onChange={chooseChatType} />
      <span>{label}</span>
    </label>)}
  </fieldset>;
  return <div className="chat-settings">
    {chatProject}
    {chatTypeContent}
    {canCompose && <ModelControls settings={settings} selectedId={navigation.selectedId} disabled={disabled} />}
  </div>;
};

export { WorkspaceSettings };
