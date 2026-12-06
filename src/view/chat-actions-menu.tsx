import { Icon } from "./icon";
import React from "react";
import { labels } from "./labels";

const ChatActionsMenu = ({ renameChat, removeChat }: { readonly renameChat: () => void; readonly removeChat: () => void }): React.ReactNode =>
  <fieldset className="popover" aria-label="Chat actions">
    <button type="button"
      onClick={renameChat}>
      <Icon name="edit" size={16} />{labels.renameChat}</button>
    <button type="button" className="destructive-action" onClick={removeChat}>
      <Icon name="trash" size={16} />{labels.deleteChat}</button>
  </fieldset>;

export { ChatActionsMenu };
