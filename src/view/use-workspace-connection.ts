import type { AppState, Generation } from "./snapshots";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";
import { nextRevision } from "./revision";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

interface WorkspaceConnectionResult {
  readonly appState: AppState;
  readonly chatRevision: number;
  readonly generations: readonly Generation[];
  readonly latestApp: React.RefObject<AppState>;
  readonly online: boolean;
  readonly projectRevision: number;
  readonly ready: boolean;
  readonly refresh: (threadId?: string) => void;
  readonly revision: number;
  readonly setApp: (state: AppState) => void;
  readonly signedIn: boolean;
  readonly signingIn: boolean;
}

type NavigationEvents = Pick<ReturnType<typeof useWorkspaceNavigation>, "isCurrentChat" | "observeAppState" | "recordLateActivity">;

const initialState: AppState = {
  account: "unknown", connection: "connecting",
  // oxlint-disable-next-line unicorn/no-null -- AppState uses null until the connection reports an error.
  error: null,
  generations: {},
};

const isGenerating = (generation?: Generation | null): boolean =>
  generation?.phase === "sending" || generation?.phase === "running" ||
  generation?.phase === "stopping" || generation?.phase === "saving";

type RevisionState = Pick<WorkspaceConnectionResult, "revision" | "projectRevision" | "chatRevision" | "refresh"> & { readonly projectsChanged: () => void; };
const useConnectionRevisions = (isCurrentChat: NavigationEvents["isCurrentChat"]): RevisionState => {
  const [revision, setRevision] = useState(0);
  const [chatRevision, setChatRevision] = useState(0);
  const [projectRevision, setProjectRevision] = useState(0);
  const refresh = useCallback((threadId?: string) => {
    setRevision(nextRevision);
    if (!hasText(threadId) || isCurrentChat(threadId)) { setChatRevision(nextRevision); }
  }, [isCurrentChat]);

  const projectsChanged = useCallback(() => { setProjectRevision(nextRevision); }, []);
  return { chatRevision, projectRevision, projectsChanged, refresh, revision };
};
const useConnectionEvents = ({ bridge, isCurrentChat, recordLateActivity, setApp, projectsChanged, refresh }: Pick<NavigationEvents, "isCurrentChat" | "recordLateActivity"> & Pick<RevisionState, "refresh" | "projectsChanged"> & { readonly bridge: AppBridge; readonly setApp: WorkspaceConnectionResult["setApp"]; }): void => {
  useEffect(() => {
    let active = true;
    let receivedState = false;
    const unsubscribe = bridge.subscribe(event => {
      if (!active) { return; }
      if (event.type === "state") {
        receivedState = true;
        setApp(event.state);
      } else if (event.type === "projectsChanged") {
        projectsChanged();
      } else if (event.type === "historyChanged") {
        refresh(event.threadId);
      } else if (event.type === "chatActivity" && isCurrentChat(event.threadId)) {
        recordLateActivity(event.turnId, event.message);
      }
    });
    const readState = async (): Promise<void> => {
      try {
        const state = await bridge.getState();

        if (active && !receivedState) { setApp(state); }
      } catch (error) {
        if (active && !receivedState) { setApp({ ...initialState, connection: "offline", error: messageFor(error) }); }
      }
    };
    void readState();
    return (): void => {
      active = false;
      unsubscribe();
    };
  }, [bridge, isCurrentChat, projectsChanged, recordLateActivity, refresh, setApp]);

};

const useWorkspaceConnection = (bridge: AppBridge, { isCurrentChat, observeAppState, recordLateActivity }: NavigationEvents): WorkspaceConnectionResult => {
  const [appState, setAppState] = useState<AppState>(initialState);
  const latestApp = useRef(initialState);
  const setApp = useCallback((state: AppState) => {
    latestApp.current = state;
    setAppState(state);
    observeAppState(state);
  }, [observeAppState]);
  const revisions = useConnectionRevisions(isCurrentChat);

  useConnectionEvents({ bridge, isCurrentChat, recordLateActivity, setApp, ...revisions });
  return {
    ...revisions, appState, generations: Object.values(appState.generations), latestApp, online: appState.connection !== "offline", ready: appState.connection === "ready", setApp, signedIn: appState.account === "signedIn", signingIn: appState.account === "signingIn",
  };
};

export { isGenerating, useWorkspaceConnection };
