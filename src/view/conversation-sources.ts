import type { useChatDelivery } from "./use-chat-delivery";
import type { useChatFeeds } from "./use-chat-feeds";
import type { useChatSettings } from "./use-chat-settings";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

type Connection = ReturnType<typeof useWorkspaceConnection>;
type Navigation = ReturnType<typeof useWorkspaceNavigation>;
type Feeds = ReturnType<typeof useChatFeeds>;
type Settings = ReturnType<typeof useChatSettings>;
type Delivery = ReturnType<typeof useChatDelivery>;

interface ConversationSources {
  readonly navigation: Navigation;
  readonly feeds: Feeds;
  readonly settings: Settings;
  readonly delivery: Delivery;
  readonly connection: Connection;
}
export type { ConversationSources, Connection, Navigation, Feeds, Settings, Delivery };
