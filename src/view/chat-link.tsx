import type { ChatSummary } from "./snapshots";
import { ChatTitle } from "./chat-title";
import { Icon } from "./icon";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import { displayName } from "./conversation";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

const shortDate = new Intl.DateTimeFormat([], { day: "numeric", month: "short" });

const fullDate = new Intl.DateTimeFormat([], { dateStyle: "medium", timeStyle: "short" });

const millisecondsPerSecond = 1000;

const ChatLink = ({
  item,
  navigation: { selectedId, openChat },
  attention,
}: {
  readonly item: ChatSummary;
  readonly navigation: SidebarProps["navigation"];
  readonly attention: boolean;
}): React.ReactNode => {
  const date = new Date(item.updatedAt * millisecondsPerSecond);
  const validDate = item.updatedAt > 0 && Number.isFinite(date.getTime());
  let icon: "matrix" | "message" = "message";
  if (item.type === "ashtray" || item.type === "ashtray-observation") {
    icon = "matrix";
  }
  const chatLinkTitle = (
    <span className="chat-link-title">
      <ChatTitle chat={item} />
    </span>
  );
  const chatCiAttention = attention && (
    <span className="chat-ci-attention ci-attention" title="CI needs attention">
      <Icon name="alert" size={14} />
      <span className="visually-hidden">{labels.ciNeedsAttention}</span>
    </span>
  );
  const openLink = React.useCallback(() => {
    openChat({ id: item.id, summary: item });
  }, [item, openChat]);
  const chatLink = (
    <button
      type="button"
      aria-current={optionalAttribute(item.id === selectedId, "true")}
      className="chat-link"
      title={displayName(item)}
      onClick={openLink}
    >
      <Icon name={icon} size={17} />
      {chatLinkTitle}
      {chatCiAttention}
      {validDate && (
        <time dateTime={date.toISOString()} title={fullDate.format(date)}>
          {shortDate.format(date)}
        </time>
      )}
    </button>
  );
  return chatLink;
};

export { ChatLink };
