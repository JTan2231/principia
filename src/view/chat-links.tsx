import type { ChatSummary } from "./snapshots";
import { ChatTitle } from "./chat-title";
import { Icon } from "./icon";
import type React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import { displayName } from "./conversation";
import { labels } from "./labels";

const epochSeconds = 0;

const millisecondsPerSecond = 1000;

const shortDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const ChatLinks = ({ items, navigation, ciAttention }: {
  readonly items: readonly ChatSummary[];
  readonly navigation: SidebarProps["navigation"];
  readonly ciAttention: ReadonlySet<string>;
}) : React.ReactNode  => {
  if ((items.length === 0)) {return null;}
  const { archived, selectChat, selectedId } = navigation;
  return <ul>
    {items.map(item => {
      const title = displayName(item);
const date = item.updatedAt > epochSeconds ? new Date(item.updatedAt * millisecondsPerSecond) : null;
const validDate = date && Number.isFinite(date.getTime()) ? date : null;
      return <li key={item.id}>
        <button type="button" aria-current={item.id === selectedId ? "true" : undefined}
          className="chat-link" title={title}
          onClick={() =>{  selectChat({ archived, id: item.id, summary: item }); }}>
          <Icon name={item.type === "ashtray" ? "matrix" : (archived ? "archive" : "message")} size={17} />
          <span className="chat-link-title"><ChatTitle chat={item} /></span>
          {ciAttention.has(item.id) && <span className="chat-ci-attention ci-attention" title="CI needs attention">
            <Icon name="alert" size={14} />
            <span className="visually-hidden">{labels.ciNeedsAttention}</span>
          </span>}
          {validDate && <time dateTime={validDate.toISOString()} title={fullDate.format(validDate)}>
            {shortDate.format(validDate)}
          </time>}
        </button>
      </li>;
    })}
  </ul>;
};

export { ChatLinks };
