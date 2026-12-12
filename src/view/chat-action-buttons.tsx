import { ChatActionsMenu } from "./chat-actions-menu";
import type { HeaderProps } from "./workspace-header-types";
import { Icon } from "./icon";
import React from "react";
import { displayName } from "./conversation";

const ChatActionButtons = ({ workspace, openConfirmation }: HeaderProps): React.ReactNode => {
  const {
    actions,
    connection,
    conversation: { generating, review },
    feeds: { activeChat },
    navigation: { selected, menu },
  } = workspace;
  const removeChat = React.useCallback(() => {
    if (activeChat) {
      openConfirmation({ chat: activeChat, type: "delete" });
    }
  }, [activeChat, openConfirmation]);

  const renameChat = React.useCallback(() => {
    if (selected && activeChat) {
      openConfirmation({ chat: selected, type: "rename" }, activeChat.name ?? displayName(activeChat));
    }
  }, [activeChat, openConfirmation, selected]);

  const { showMenu, setShowMenu } = menu;
  const handleChatActions = React.useCallback(() => {
    setShowMenu((value) => !value);
  }, [setShowMenu]);

  if (!selected || !activeChat || selected.id.startsWith("@")) {
    return false;
  }
  return (
    <div className="chat-actions" ref={menu.actions}>
      <button
        type="button"
        className="icon-button"
        aria-label="Chat actions"
        aria-expanded={showMenu}
        onClick={handleChatActions}
        disabled={!connection.ready || actions.busy || generating || review.revising}
      >
        <Icon name="more" />
      </button>
      {showMenu && <ChatActionsMenu renameChat={renameChat} removeChat={removeChat} />}
    </div>
  );
};

export { ChatActionButtons };
