type ModelSpeed = "normal" | "fast" | "ultra";

interface ChatStartingSettings {
  readonly model: string;
  readonly effort: string | null;
  readonly speed: ModelSpeed;
}

interface ModelOption {
  model: string;
  displayName: string;
  isDefault: boolean;
  defaultReasoningEffort: string;
  supportedReasoningEfforts: string[];
  speeds: ModelSpeed[];
  inputModalities: readonly string[];
}

const isModelSpeed = (value: unknown): value is ModelSpeed =>
  value === "normal" || value === "fast" || value === "ultra";

const tiers = { fast: "priority", normal: "default", ultra: "ultrafast" } as const;

const tierFromSpeed = (speed: ModelSpeed): string => tiers[speed];

const speedFromTier = (tier: string | null): ModelSpeed => {
  if (tier === tiers.fast) { return "fast"; }
  if (tier === tiers.ultra) { return "ultra"; }
  return "normal";
};

export { type ChatStartingSettings, type ModelOption, type ModelSpeed, isModelSpeed, speedFromTier, tierFromSpeed };
