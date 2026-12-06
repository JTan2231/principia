import { ChatLink } from "./chat-link";
import type { ChatSummary } from "./snapshots";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";

const ChatLinks = ({ items, navigation, ciAttention }: {
  readonly items: readonly ChatSummary[];
  readonly navigation: SidebarProps["navigation"];
  readonly ciAttention: ReadonlySet<string>;
}): React.ReactNode => {
  if (items.length === 0) { return false; }
  return <ul>{items.map(item => <li key={item.id}><ChatLink item={item} navigation={navigation} attention={ciAttention.has(item.id)} /></li>)}</ul>;
};
export { ChatLinks };
