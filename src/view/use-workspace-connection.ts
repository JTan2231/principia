import { useCallback, useEffect, useRef, useState } from "react";
import type { AppBridge, AppState, Generation } from "../shared/rpc";
import { upsertLateActivity } from "./conversation";
import type { LateActivity } from "./conversation";
import { messageFor } from "./feed";

const initialState: AppState = {
  connection: "connecting", account: "unknown", generations: {}, error: null,
};

export function isGenerating(generation?: Generation | null) {
  return generation?.phase === "sending" || generation?.phase === "running" ||
    generation?.phase === "stopping" || generation?.phase === "saving";
}

export function generationFor(state: AppState, clientId: string) {
  return Object.hasOwn(state.generations, clientId) ? state.generations[clientId] : undefined;
}

export function useWorkspaceConnection(bridge: AppBridge) {
  const [appState, setAppState] = useState<AppState>(initialState);
  const latestApp = useRef(initialState);
  const setApp = useCallback((state: AppState) => {
    latestApp.current = state;
    setAppState(state);
  }, []);
  const [revision, setRevision] = useState(0);
  const [chatRevision, setChatRevision] = useState(0);
  const [projectRevision, setProjectRevision] = useState(0);
  const [lateActivity, setLateActivity] = useState<LateActivity>(() => new Map());
  const currentSelection = useRef("");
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
        if (!event.threadId || event.threadId === currentSelection.current) {
          setChatRevision(value => value + 1);
        }
      } else if (event.type === "chatActivity" && event.threadId === currentSelection.current) {
        setLateActivity(previous => upsertLateActivity(previous, event.turnId, event.message));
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
  }, [bridge, setApp]);

  const refresh = useCallback((threadId?: string) => {
    setRevision(value => value + 1);
    if (!threadId || threadId === currentSelection.current) setChatRevision(value => value + 1);
  }, []);

  const getCurrentSelection = useCallback(() => currentSelection.current, []);
  const setCurrentSelection = useCallback((selection: string) => { currentSelection.current = selection; }, []);
  const clearLateActivity = useCallback(() => setLateActivity(new Map()), []);
  return {
    appState, latestApp, setApp, revision, chatRevision, projectRevision, lateActivity, getCurrentSelection, setCurrentSelection,
    ready, signedIn, online, signingIn, generations, refresh, clearLateActivity,
  };
}
