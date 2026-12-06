import { initialRevision, nextRevision } from "./revision";
import type { AppState, Generation } from "./snapshots";
import { hasText } from "#src/shared/text";
import type { AppBridge } from "#src/shared/rpc";
import { type LateActivity, upsertLateActivity } from "./conversation";
import { useCallback, useEffect, useRef, useState } from "react";
import { messageFor } from "./feed";

interface WorkspaceConnectionResult {
  readonly appState: AppState;
  readonly chatRevision: number;
  readonly clearLateActivity: () => void;
  readonly generations: readonly Generation[];
  readonly getCurrentSelection: () => string;
  readonly lateActivity: LateActivity;
  readonly latestApp: React.RefObject<AppState>;
  readonly online: boolean;
  readonly projectRevision: number;
  readonly ready: boolean;
  readonly refresh: (threadId?: string) => void;
  readonly revision: number;
  readonly setApp: (state: AppState) => void;
  readonly setCurrentSelection: (selection: string) => void;
  readonly signedIn: boolean;
  readonly signingIn: boolean;
}

const initialState: AppState = {
  account: "unknown", connection: "connecting", error: null, generations: {},
};

const isGenerating = (generation?: Generation | null) : boolean => {
  return generation?.phase === "sending" || generation?.phase === "running" ||
    generation?.phase === "stopping" || generation?.phase === "saving";
};

const generationFor = (state: AppState, clientId: string) : Generation | undefined => {
  if (Object.hasOwn(state.generations, clientId)) { return state.generations[clientId]; }
return;
};

const useWorkspaceConnection = (bridge: AppBridge)  : WorkspaceConnectionResult => {
  const [appState, setAppState] = useState<AppState>(initialState);
const latestApp = useRef(initialState);
const setApp = useCallback((state: AppState) => {
    latestApp.current = state;
    setAppState(state);
  }, []);
const [revision, setRevision] = useState(initialRevision);
const [chatRevision, setChatRevision] = useState(initialRevision);
const [projectRevision, setProjectRevision] = useState(initialRevision);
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
      if (!active) {return;}
      if (event.type === "state") {
        receivedState = true;
        setApp(event.state);
      } else if (event.type === "projectsChanged") {
        setProjectRevision(nextRevision);
      } else if (event.type === "historyChanged") {
        setRevision(nextRevision);
        if (!hasText(event.threadId) || event.threadId === currentSelection.current) {
          setChatRevision(nextRevision);
        }
      } else if (event.type === "chatActivity" && event.threadId === currentSelection.current) {
        setLateActivity(previous => upsertLateActivity(previous, event.turnId, event.message));
      }
    });
    void bridge.getState().then(state => {
      if (active && !receivedState) {setApp(state);}
    }, (error: unknown) => {
      if (active && !receivedState) {setApp({ ...initialState, connection: "offline", error: messageFor(error) });}
    });
    return (): void => {
      active = false;
      unsubscribe();
    };
  }, [bridge, setApp]);

  const refresh = useCallback((threadId?: string) => {
    setRevision(nextRevision);
    if (!hasText(threadId) || threadId === currentSelection.current) {setChatRevision(nextRevision);}
  }, []);
const getCurrentSelection = useCallback(() => currentSelection.current, []);
const setCurrentSelection = useCallback((selection: string) => { currentSelection.current = selection; }, []);
const clearLateActivity = useCallback(() =>{  setLateActivity(new Map()); }, []);
  return {
    appState, chatRevision, clearLateActivity, generations, getCurrentSelection, lateActivity, latestApp, online, projectRevision, ready, refresh, revision, setApp, setCurrentSelection, signedIn, signingIn,
  };
};

export { generationFor, isGenerating, useWorkspaceConnection };
