import { useCallback, useEffect, useRef, useState } from "react";
import type { AppBridge, AppState, Generation } from "../shared/rpc";
import { messageFor } from "./feed";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

type NavigationEvents = Pick<ReturnType<typeof useWorkspaceNavigation>, "isCurrentChat" | "observeAppState" | "recordLateActivity">;

const initialState: AppState = {
  connection: "connecting", account: "unknown", generations: {}, error: null,
};

export function isGenerating(generation?: Generation | null) {
  return generation?.phase === "sending" || generation?.phase === "running" ||
    generation?.phase === "stopping" || generation?.phase === "saving";
}

export function useWorkspaceConnection(bridge: AppBridge, { isCurrentChat, observeAppState, recordLateActivity }: NavigationEvents) {
  const [appState, setAppState] = useState<AppState>(initialState);
  const latestApp = useRef(initialState);
  const setApp = useCallback((state: AppState) => {
    latestApp.current = state;
    setAppState(state);
    observeAppState(state);
  }, [observeAppState]);
  const [revision, setRevision] = useState(0);
  const [chatRevision, setChatRevision] = useState(0);
  const [projectRevision, setProjectRevision] = useState(0);
  const ready = appState.connection === "ready";
  const signedIn = appState.account === "signedIn";
  const online = appState.connection !== "offline";
  const signingIn = appState.account === "signingIn";
  const generations = Object.values(appState.generations);

  useEffect(() => {
    let active = true;
    let receivedState = false;
    const unsubscribe = bridge.subscribe(event => {
      if (!active) return;
      if (event.type === "state") {
        receivedState = true;
        setApp(event.state);
      } else if (event.type === "projectsChanged") {
        setProjectRevision(value => value + 1);
      } else if (event.type === "historyChanged") {
        setRevision(value => value + 1);
        if (!event.threadId || isCurrentChat(event.threadId)) {
          setChatRevision(value => value + 1);
        }
      } else if (event.type === "chatActivity" && isCurrentChat(event.threadId)) {
        recordLateActivity(event.turnId, event.message);
      }
    });
    void bridge.getState().then(state => {
      if (active && !receivedState) setApp(state);
    }, (error: unknown) => {
      if (active && !receivedState) setApp({ ...initialState, connection: "offline", error: messageFor(error) });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge, isCurrentChat, recordLateActivity, setApp]);

  const refresh = useCallback((threadId?: string) => {
    setRevision(value => value + 1);
    if (!threadId || isCurrentChat(threadId)) setChatRevision(value => value + 1);
  }, [isCurrentChat]);

  return {
    appState, latestApp, setApp, revision, chatRevision, projectRevision,
    ready, signedIn, online, signingIn, generations, refresh,
  };
}
