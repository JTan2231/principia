import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import { ModelPicker } from "./model-picker";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { permissionLabels } from "./use-chat-settings";

const chatTypeOptions = [
  { label: "Chat", value: "chat" },
  { label: "Ashtray draft", value: "ashtray" },
] as const;

const effortLabel = (effort: string) : string => {
  if (effort === "xhigh") {return "Extra high";}
  const words = effort.replaceAll(/[-_]/gu, " ");
  return words.replace(/^./u, char => char.toUpperCase());
};

const WorkspaceSettings = ({ workspace }: { readonly workspace: ChatWorkspace }) : React.ReactNode  => {
  const { actions, conversation, feeds, navigation, settings } = workspace;
const { projectId, project } = feeds;
const { canCompose, generating, isNewChat, sendingDraft } = conversation;
const { newChatDefaults, newChatType, efforts, effortValue, permissionValue, updateChatSettings, choosePermissions } = settings;
const disabled = actions.busy || generating;

  return <div className="chat-settings">
    {hasText(projectId) && <span className="chat-project" title={project?.path}>
      <Icon name="folder" size={15} />
      <span>{project && <span className="visually-hidden">{labels.projectFolder}</span>}{project?.name ?? "Project folder"}</span>
    </span>}
    {isNewChat && <fieldset className="chat-type" disabled={actions.busy || sendingDraft || newChatDefaults === null}>
      <legend className="visually-hidden">{labels.chatType}</legend>
      {chatTypeOptions.map(({ value, label }) => <label key={value}>
        <input type="radio" name="chat-type" className="visually-hidden" value={value}
          checked={newChatType === value} onChange={() =>{  updateChatSettings({ type: value }); }} />
        <span>{label}</span>
      </label>)}
    </fieldset>}
    {canCompose && <>
      <ModelPicker settings={settings} selectedId={navigation.selectedId} disabled={disabled} />
      <select className="settings-picker" aria-label="Reasoning effort" title="Reasoning effort" value={effortValue}
        disabled={disabled || (efforts.length === 0)}
        onChange={event =>{  updateChatSettings({ effort: event.target.value }); }}>
        {!efforts.includes(effortValue) &&
          <option value={effortValue}>{effortValue ? effortLabel(effortValue) : "Reasoning effort"}</option>}
        {efforts.map(effort => <option key={effort} value={effort}>{effortLabel(effort)}</option>)}
      </select>
      <select className="settings-picker" aria-label="Permissions" title="Permissions" value={permissionValue}
        disabled={disabled} onChange={event =>{  choosePermissions(event.currentTarget.value); }}>
        {Object.entries(permissionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </>}
  </div>;
};

export { WorkspaceSettings };
