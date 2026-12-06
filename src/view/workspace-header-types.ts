import type { ChatCommands, ChatConfirmation } from "./chat-commands";
import type { ChatWorkspace } from "./use-chat-workspace";

interface HeaderProps {
  readonly workspace: ChatWorkspace;
  readonly openConfirmation: ChatConfirmation["openConfirmation"];
  readonly toggleArchive: ChatCommands["toggleArchive"];
}

export { type HeaderProps };
