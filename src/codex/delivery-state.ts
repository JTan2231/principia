import type { Generation } from "#src/shared/rpc";
import { optional } from "./protocol-fields";

type ActiveStage = "preparing" | "cancelingPreparation" | "awaitingStart" | "stopPending" | "running" | "interruptRequested";
type TerminalStage = "completed" | "interrupted" | "failed";
type KnownStage = ActiveStage | "saving" | TerminalStage;
type DeliveryState = { readonly stage: KnownStage } | { readonly stage: "unknown"; readonly previous: ActiveStage };
type DeliveryEvent = "dispatch" | "stop" | "cancel" | "started" | "interrupt" | "interruptFailed" | "startFailed" |
  "completed" | "interrupted" | "failed" | "save" | "saved" | "missing";

const turnResults = { completed: "completed", failed: "failed", interrupted: "interrupted", save: "saving" } as const;
type Transitions = Readonly<Partial<Record<DeliveryEvent, KnownStage>>>;
const transitions: Readonly<Record<KnownStage, Transitions>> = {
  awaitingStart: { ...turnResults, startFailed: "failed", started: "running", stop: "stopPending" },
  cancelingPreparation: { cancel: "interrupted", startFailed: "interrupted" },
  completed: {},
  failed: {},
  interruptRequested: { ...turnResults, interruptFailed: "running", started: "interruptRequested" },
  interrupted: {},
  preparing: { dispatch: "awaitingStart", startFailed: "failed", stop: "cancelingPreparation" },
  running: { ...turnResults, started: "running", stop: "stopPending" },
  saving: { failed: "failed", saved: "completed" },
  stopPending: { ...turnResults, interrupt: "interruptRequested", startFailed: "failed", started: "stopPending" },
};

const disconnectedState = ({ stage }: DeliveryState): DeliveryState | undefined => {
  if (stage === "saving" || stage === "completed" || stage === "interrupted" || stage === "failed" || stage === "unknown") {
    return optional();
  }
  return { previous: stage, stage: "unknown" };
};

const acceptsRootEvents = (state: DeliveryState): boolean => {
  if (state.stage === "unknown") {
    return Boolean(transitions[state.previous].started);
  }
  return Boolean(transitions[state.stage].started);
};

const nextDelivery = (state: DeliveryState, event: DeliveryEvent): DeliveryState | undefined => {
  if (state.stage === "unknown") {
    if (event === "missing") {
      return { stage: "failed" };
    }
    if (Object.hasOwn(turnResults, event)) {
      const stage = transitions[state.previous][event];
      return stage && { stage };
    }
    return optional();
  }
  const stage = transitions[state.stage][event];
  return stage && { stage };
};

const phases: Readonly<Record<DeliveryState["stage"], Generation["phase"]>> = {
  awaitingStart: "sending",
  cancelingPreparation: "stopping",
  completed: "completed",
  failed: "failed",
  interruptRequested: "stopping",
  interrupted: "interrupted",
  preparing: "sending",
  running: "running",
  saving: "saving",
  stopPending: "stopping",
  unknown: "unknown",
};

const deliveryPhase = ({ stage }: DeliveryState): Generation["phase"] => phases[stage];

export { type DeliveryEvent, type DeliveryState, acceptsRootEvents, deliveryPhase, disconnectedState, nextDelivery };
