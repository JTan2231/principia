import type { ModelOption, ModelSpeed } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Methods } from "./rpc-methods";
import { speedFromTier } from "#src/shared/model-speed";

type CatalogEntry = DeepReadonly<Methods["model/list"][1]["data"][number]>;
type Requirements = DeepReadonly<Methods["configRequirements/read"][1]>;

const modelSpeeds = (tiers: CatalogEntry["serviceTiers"], limits: Requirements): ModelSpeed[] => {
  const speeds: ModelSpeed[] = ["normal"];
  const advertised = new Set(tiers?.map(({ id }) => speedFromTier(id)));
  const features = limits.requirements?.featureRequirements;
  const fastEnabled = features?.fast_mode !== false;
  if (fastEnabled && advertised.has("fast")) {
    speeds.push("fast");
  }
  const ultraEnabled = features?.ultrafast_mode !== false && (limits.supportsIndependentSpeedModes === true || fastEnabled);
  if (ultraEnabled && advertised.has("ultra")) {
    speeds.push("ultra");
  }
  return speeds;
};

const modelOption = (entry: CatalogEntry, limits: Requirements): ModelOption => ({
  defaultReasoningEffort: entry.defaultReasoningEffort,
  displayName: entry.displayName,
  inputModalities: [...entry.inputModalities],
  isDefault: entry.isDefault,
  model: entry.model,
  speeds: modelSpeeds(entry.serviceTiers, limits),
  supportedReasoningEfforts: (entry.supportedReasoningEfforts ?? []).map((option) => option.reasoningEffort),
});

export { modelOption };
