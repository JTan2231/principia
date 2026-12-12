import type { AppEvent } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";

type Activity = DeepReadonly<Extract<AppEvent, { type: "chatActivity" }>>;
export interface ActivityUpdate {
  sequence: number;
  event: Activity;
}

// Most events are reflected in current state. Late activity can arrive after the turn settles.
export function deviceEvents() {
  let revision = Date.now();
  let sequence = revision;
  const recent: ActivityUpdate[] = [];
  return {
    revision: () => revision,
    recent: () => recent.slice(),
    observe(event: DeepReadonly<AppEvent>) {
      if (["projectsChanged", "historyChanged", "chatDeleted"].includes(event.type)) revision++;
      if (event.type === "chatActivity") {
        recent.push({ sequence: ++sequence, event });
        if (recent.length > 64) recent.shift();
      }
      if (event.type === "chatDeleted") {
        for (let i = recent.length - 1; i >= 0; i--)
          if (recent[i].event.threadId === event.threadId) recent.splice(i, 1);
      }
    },
  };
}
