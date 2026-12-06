import { ChatTitle } from "./chat-title";
import type { HeaderProps } from "./workspace-header-types";
import { Icon } from "./icon";
import type React from "react";
import { displayName } from "./conversation";
import { labels } from "./labels";

const HeaderMain = ({ workspace, openConfirmation, toggleArchive }: HeaderProps) : React.ReactNode  => {
  const { actions, connection, conversation, feeds, navigation } = workspace;
const { archived, selected, sidebarOpen, setSidebarOpen, menu } = navigation;
const { activeChat, project } = feeds;
const { isAshtray, generating, review } = conversation;
const { showMenu, setShowMenu } = menu;
const selectedArchived = selected?.archived === true;
const title = selected ? displayName(activeChat) : archived ? "Archived chats" : isAshtray ? "New Ashtray draft" : "New chat";

  let archiveIcon: "archive" | "restore" = "archive";
if (selectedArchived) { archiveIcon = "restore"; }
return <div className="workspace-header-main">
    <button type="button" className="icon-button sidebar-toggle" aria-label="Show history"
      aria-expanded={sidebarOpen} onClick={() =>{  setSidebarOpen(value => !value); }}>
      <Icon name="sidebar" />
    </button>
    <div className="workspace-heading">
      {selected && <Icon name={isAshtray ? "matrix" : (selectedArchived ? "archive" : "message")} size={17} />}
      <span title={title}>{selected && <ChatTitle chat={activeChat} />}{!selected && title}</span>
      {selectedArchived && <small>{labels.archived}</small>}
      {selectedArchived && project && <span className="archived-project" title={project.path}>{project.name}</span>}
    </div>
    {selected && activeChat && <div className="chat-actions" ref={menu.actions}>
      <button type="button" className="icon-button" aria-label="Chat actions" aria-expanded={showMenu}
        onClick={() =>{  setShowMenu(value => !value); }} disabled={!connection.ready || actions.busy || generating || review.revising}>
        <Icon name="more" />
      </button>
      {showMenu && <fieldset className="popover" aria-label="Chat actions">
        {!selected.archived && <button type="button"
          onClick={() =>{  openConfirmation({ chat: selected, type: "rename" }, activeChat.name ?? displayName(activeChat)); }}>
          <Icon name="edit" size={16} />{labels.renameChat}</button>}
        <button type="button" onClick={toggleArchive}>
          <Icon name={archiveIcon} size={16} />
          {selected.archived ? "Restore chat" : "Archive chat"}
        </button>
        <button type="button" className="destructive-action" onClick={() =>{  openConfirmation({ chat: selected, type: "delete" }); }}>
          <Icon name="trash" size={16} />{labels.deleteChat}</button>
      </fieldset>}
    </div>}
  </div>;
};

export { HeaderMain };
