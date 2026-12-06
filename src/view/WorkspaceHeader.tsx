import type { ChatCommands, ChatConfirmation } from "./chat-commands";
import { ChatTitle } from "./ChatTitle";
import { displayName } from "./conversation";
import { Icon } from "./Icon";
import { permissionLabels } from "./use-chat-settings";
import type { ChatWorkspace } from "./use-chat-workspace";

type HeaderProps = {
  workspace: ChatWorkspace;
  openConfirmation: ChatConfirmation["openConfirmation"];
  toggleArchive: ChatCommands["toggleArchive"];
};

const chatTypeOptions = [
  { value: "chat", label: "Chat" },
  { value: "ashtray", label: "Ashtray draft" },
] as const;

function effortLabel(effort: string) {
  if (effort === "xhigh") return "Extra high";
  const words = effort.replaceAll(/[-_]/gu, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function HeaderMain({ workspace, openConfirmation, toggleArchive }: HeaderProps) {
  const { actions, connection, conversation, feeds, navigation } = workspace;
  const { archived, selected, sidebarOpen, setSidebarOpen, menu } = navigation;
  const { activeChat, project } = feeds;
  const { isAshtray, generating, review } = conversation;
  const { showMenu, setShowMenu } = menu;
  const selectedArchived = selected?.archived === true;
  const title = selected ? displayName(activeChat) : archived ? "Archived chats" : isAshtray ? "New Ashtray draft" : "New chat";

  return <div className="workspace-header-main">
    <button type="button" className="icon-button sidebar-toggle" aria-label="Show history"
      aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(value => !value)}>
      <Icon name="sidebar" />
    </button>
    <div className="workspace-heading">
      {selected && <Icon name={isAshtray ? "matrix" : selectedArchived ? "archive" : "message"} size={17} />}
      <span title={title}>{selected ? <ChatTitle chat={activeChat} /> : title}</span>
      {selectedArchived && <small>Archived</small>}
      {selectedArchived && project && <span className="archived-project" title={project.path}>{project.name}</span>}
    </div>
    {selected && activeChat && <div className="chat-actions" ref={menu.actions}>
      <button type="button" className="icon-button" aria-label="Chat actions" aria-expanded={showMenu}
        onClick={() => setShowMenu(value => !value)} disabled={!connection.ready || actions.busy || generating || review.revising}>
        <Icon name="more" />
      </button>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- This popover groups action buttons outside a form. */}
      {showMenu && <div className="popover" role="group" aria-label="Chat actions">
        {!selected.archived && <button type="button"
          onClick={() => openConfirmation({ type: "rename", chat: selected }, activeChat.name ?? displayName(activeChat))}>
          <Icon name="edit" size={16} />Rename chat
        </button>}
        <button type="button" onClick={toggleArchive}>
          <Icon name={selected.archived ? "restore" : "archive"} size={16} />
          {selected.archived ? "Restore chat" : "Archive chat"}
        </button>
        <button type="button" className="destructive-action" onClick={() => openConfirmation({ type: "delete", chat: selected })}>
          <Icon name="trash" size={16} />Delete chat
        </button>
      </div>}
    </div>}
  </div>;
}

function ModelPicker({ settings, selectedId, disabled }: {
  settings: ChatWorkspace["settings"];
  selectedId?: string;
  disabled: boolean;
}) {
  const { modelCatalog, retryModels, modelValue, models, currentModel, unlistedModel, effortValue, updateChatSettings } = settings;
  if (modelCatalog === "failed") {
    return <button type="button" className="text-button" disabled={disabled} onClick={retryModels}>Retry loading models</button>;
  }
  const fallbackLabel = modelCatalog === "loading" ? "Loading models…" : selectedId ? "Chat model" : "Codex default";
  return <select className="settings-picker" aria-label="Model" value={modelValue}
    disabled={disabled || models.length === 0} onChange={event => {
      const model = event.target.value;
      const compatibleEffort = models.find(option => option.model === model)?.supportedReasoningEfforts.includes(effortValue);
      updateChatSettings({
        model: selectedId && model === currentModel ? undefined : model,
        effort: compatibleEffort === true ? effortValue : undefined,
      });
    }}>
    {!models.some(model => model.model === unlistedModel) && <option value={unlistedModel}>
      {unlistedModel === "" ? fallbackLabel : unlistedModel}
    </option>}
    {models.map(model => <option key={model.model} value={model.model}>{model.displayName}</option>)}
  </select>;
}

function WorkspaceSettings({ workspace }: { workspace: ChatWorkspace }) {
  const { actions, conversation, feeds, navigation, settings } = workspace;
  const { projectId, project } = feeds;
  const { canCompose, generating, isNewChat, sendingDraft } = conversation;
  const { newChatDefaults, newChatType, efforts, effortValue, permissionValue, updateChatSettings, choosePermissions } = settings;
  const disabled = actions.busy || generating;

  return <div className="chat-settings">
    {projectId && <span className="chat-project" title={project?.path}>
      <Icon name="folder" size={15} />
      <span>{project && <span className="visually-hidden">Project folder </span>}{project?.name ?? "Project folder"}</span>
    </span>}
    {isNewChat && <fieldset className="chat-type" disabled={actions.busy || sendingDraft || newChatDefaults === null}>
      <legend className="visually-hidden">Chat type</legend>
      {chatTypeOptions.map(({ value, label }) => <label key={value}>
        <input type="radio" name="chat-type" className="visually-hidden" value={value}
          checked={newChatType === value} onChange={() => updateChatSettings({ type: value })} />
        <span>{label}</span>
      </label>)}
    </fieldset>}
    {canCompose && <>
      <ModelPicker settings={settings} selectedId={navigation.selectedId} disabled={disabled} />
      <select className="settings-picker" aria-label="Reasoning effort" title="Reasoning effort" value={effortValue}
        disabled={disabled || efforts.length === 0}
        onChange={event => updateChatSettings({ effort: event.target.value })}>
        {!efforts.includes(effortValue) &&
          <option value={effortValue}>{effortValue ? effortLabel(effortValue) : "Reasoning effort"}</option>}
        {efforts.map(effort => <option key={effort} value={effort}>{effortLabel(effort)}</option>)}
      </select>
      <select className="settings-picker" aria-label="Permissions" title="Permissions" value={permissionValue}
        disabled={disabled} onChange={event => choosePermissions(event.currentTarget.value)}>
        {Object.entries(permissionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </>}
  </div>;
}

export function WorkspaceHeader({ workspace, openConfirmation, toggleArchive }: HeaderProps) {
  const { connection, conversation, feeds } = workspace;
  const { canCompose, isNewChat, showComposer } = conversation;
  const shouldSignIn = !canCompose && connection.ready && !connection.signedIn;
  const showSettings = showComposer && !shouldSignIn && (Boolean(feeds.projectId) || isNewChat || canCompose);
  return <header className="workspace-header">
    <HeaderMain workspace={workspace} openConfirmation={openConfirmation} toggleArchive={toggleArchive} />
    {showSettings && <WorkspaceSettings workspace={workspace} />}
  </header>;
}
