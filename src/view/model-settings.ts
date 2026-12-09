import type { ChatSummary, ModelOption, NewChatDefaults } from "./snapshots";
import type { ModelSpeed } from "#src/shared/rpc";
import { hasText } from "#src/shared/text";

type ChatOptions = Omit<NewChatDefaults, "type">;
type ModelCatalog = readonly ModelOption[] | "loading" | "failed";
interface ModelInput {
  readonly catalog: ModelCatalog;
  readonly selectedId?: string;
  readonly activeChat?: ChatSummary;
  readonly options?: ChatOptions;
  readonly newOptions?: NewChatDefaults;
}
interface ModelSettings {
  readonly currentModel: string;
  readonly modelOverride?: string;
  readonly modelValue: string;
  readonly models: readonly ModelOption[];
  readonly selectedModel?: ModelOption;
  readonly unlistedModel: string;
  readonly effortValue: string;
  readonly efforts: readonly string[];
  readonly pendingEffort?: string;
  readonly speedValue: ModelSpeed;
  readonly speedOverride?: ModelSpeed;
}

const acceptedOptions = (options: ChatOptions | undefined, catalog: ModelCatalog): ChatOptions => {
  if (!options) { return {}; }
  if (typeof catalog === "string" || catalog.some(item => item.model === options.model)) { return options; }
  if (!hasText(options.model)) { return { effort: options.effort, speed: options.speed }; }
  return {};
};

const pendingSettings = (input: ModelInput, currentModel: string): ChatOptions => {
  if (input.options?.model === currentModel) { return {}; }
  return acceptedOptions(input.options, input.catalog);
};

const newChatModel = (models: readonly ModelOption[], options: ChatOptions): string =>
  options.model ?? models.find(model => model.isDefault)?.model ?? "";

const effortForModel = (options: ChatOptions, modelValue: string): ChatOptions => {
  if (hasText(options.model) && options.model !== modelValue) { return {}; }
  return options;
};
const effortSource = (input: ModelInput, modelValue: string, pending: ChatOptions): Pick<ModelSettings, "pendingEffort"> & { readonly saved?: string | null; } => {
  const options = input.options ?? {};
  const { effort: pendingEffort } = effortForModel(options, modelValue);
  if (!hasText(input.selectedId)) {
    return { pendingEffort, saved: acceptedOptions(input.newOptions, input.catalog).effort };
  }
  if (hasText(pending.model)) { return { pendingEffort, saved: pendingEffort }; }
  return { pendingEffort, saved: pendingEffort ?? input.activeChat?.reasoningEffort };
};

const modelList = (catalog: ModelCatalog): readonly ModelOption[] => {
  if (typeof catalog === "string") { return []; }
  return catalog;
};

const speedSettings = (input: ModelInput, selectedModel: ModelOption | undefined, pending: ChatOptions): Pick<ModelSettings, "speedValue" | "speedOverride"> => {
  let saved = acceptedOptions(input.newOptions, input.catalog).speed;
  if (hasText(input.selectedId)) { saved = input.activeChat?.speed; }
  const requested = pending.speed ?? saved ?? "normal";
  if (typeof input.catalog !== "string" && requested !== "normal" && selectedModel?.speeds.includes(requested) !== true) {
    return { speedOverride: "normal", speedValue: "normal" };
  }
  return { speedOverride: pending.speed, speedValue: requested };
};

const modelCapabilities = (input: ModelInput, modelValue: string, pending: ChatOptions): Pick<ModelSettings, "efforts" | "effortValue" | "pendingEffort" | "selectedModel" | "speedValue" | "speedOverride"> => {
  const { pendingEffort, saved } = effortSource(input, modelValue, pending);
  const selectedModel = modelList(input.catalog).find(model => model.model === modelValue);
  const efforts = selectedModel?.supportedReasoningEfforts ?? [];
  let effortValue = selectedModel?.defaultReasoningEffort ?? "";
  if (selectedModel && efforts.includes(saved ?? "") || !selectedModel && (typeof input.catalog === "string" || hasText(input.selectedId))) {
    effortValue = saved ?? effortValue;
  }
  return { effortValue, efforts, pendingEffort, selectedModel, ...speedSettings(input, selectedModel, pending) };
};

const resolveModelSettings = (input: ModelInput): ModelSettings => {
  const models = modelList(input.catalog);
  const currentModel = input.activeChat?.model ?? "";
  const pending = pendingSettings(input, currentModel);
  let modelValue = newChatModel(models, acceptedOptions(input.newOptions, input.catalog));
  if (hasText(input.selectedId)) { modelValue = pending.model ?? currentModel; }
  let unlistedModel = modelValue;
  if (hasText(input.selectedId) && typeof input.catalog !== "string") { unlistedModel = currentModel; }
  return { currentModel, modelOverride: pending.model, modelValue, models, unlistedModel, ...modelCapabilities(input, modelValue, pending) };
};
export { type ChatOptions, type ModelCatalog, type ModelSettings, resolveModelSettings };
