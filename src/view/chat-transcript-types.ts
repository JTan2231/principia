import type { ChatConfirmation } from "./chat-commands";
import type { ChatWorkspace } from "./use-chat-workspace";

interface TranscriptProps {
  readonly workspace: ChatWorkspace;
  readonly openConfirmation?: ChatConfirmation["openConfirmation"];
}

export { type TranscriptProps };
