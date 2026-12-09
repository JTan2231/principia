import type { AppBridge, DraftTabStatus } from "#src/shared/rpc";
import type { AppState, Generation } from "./snapshots";
import { useCallback, useEffect, useState } from "react";
import { hasText } from "#src/shared/text";
import { nextRevision } from "./revision";
import { useFeed } from "./feed";

// Refresh when the draft changes phase, including when another tab is active.
const lifecycleKey = (state: AppState, threadId: string): string => {
  const live = Object.entries(state.generations).find(([, generation]: readonly [string, Generation]) => generation.threadId === threadId);
  const generation = live?.[1];
  const ashtray = generation?.ashtray;
  return JSON.stringify([
    state.connection, live?.[0], generation?.phase, generation?.turnId, generation?.approvals?.length,
    ashtray?.draft?.name, ashtray?.approvedDraftName, ashtray?.error, state.ashtrayRevisions?.[threadId]?.phase,
  ]);
};

const useDraftTabStatus = (bridge: AppBridge, threadId: string): DraftTabStatus | null | undefined => {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let previous = "";
    return bridge.subscribe(event => {
      if (event.type === "state") {
        const key = lifecycleKey(event.state, threadId);
        if (previous === key) { return; }
        previous = key;
      } else if (event.type !== "historyChanged" || (hasText(event.threadId) && event.threadId !== threadId)) {
        return;
      }
      setRevision(nextRevision);
    });
  }, [bridge, threadId]);
  const read = useCallback(async () => bridge.readDraftTabStatus({ threadId }), [bridge, threadId]);
  const feed = useFeed({ key: threadId, read, ready: true, revision });
  if (hasText(feed.error)) { return { phase: "unavailable" }; }
  return feed.pages.at(0);
};

export { useDraftTabStatus };
