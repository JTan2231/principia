import { useAccount, useDesktop } from "#devices/view";
import { useCallback, useState } from "react";
import type { AppState } from "./snapshots";
import type { ChatWorkspace } from "./use-chat-workspace";

interface CodexAccount {
  readonly connection: ChatWorkspace["connection"];
  readonly desktop: boolean;
  readonly isOpen: boolean;
  readonly open: () => void;
  readonly close: () => void;
  readonly status: string;
  readonly action?: string;
}

const accountLabels = ({ connection, account }: AppState): Pick<CodexAccount, "action" | "status"> => {
  if (connection === "connecting") { return { status: "Connecting" }; }
  if (connection === "offline") { return { action: "Reconnect", status: "Offline" }; }
  if (account === "signedIn") { return { action: "Sign out", status: "Connected" }; }
  if (account === "signingIn") { return { action: "Cancel sign-in", status: "Signing in" }; }
  return { action: "Sign in with ChatGPT", status: "Signed out" };
};

const useCodexAccount = (connection: ChatWorkspace["connection"]): CodexAccount => {
  const account = useAccount(connection);
  const desktop = useDesktop();
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => { setIsOpen(true); }, []);
  const close = useCallback(() => { setIsOpen(false); }, []);
  return { ...accountLabels(account.appState), close, connection: account, desktop, isOpen, open };
};

export { type CodexAccount, useCodexAccount };
