import type { ChatWorkspace } from "./use-chat-workspace";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const ModelPicker = ({ settings, selectedId, disabled }: {
  readonly settings: ChatWorkspace["settings"];
  readonly selectedId?: string;
  readonly disabled: boolean;
}) : React.ReactNode  => {
  const { modelCatalog, retryModels, modelValue, models, currentModel, unlistedModel, effortValue, updateChatSettings } = settings;
  if (modelCatalog === "failed") {
    return <button type="button" className="text-button" disabled={disabled} onClick={retryModels}>{labels.retryLoadingModels}</button>;
  }
  const fallbackLabel = modelCatalog === "loading" ? "Loading models…" : (hasText(selectedId) ? "Chat model" : "Codex default");
  return <select className="settings-picker" aria-label="Model" value={modelValue}
    disabled={disabled || (models.length === 0)} onChange={event => {
      const model = event.target.value;
const compatibleEffort = models.find(option => option.model === model)?.supportedReasoningEfforts.includes(effortValue);
      updateChatSettings({
        effort: compatibleEffort === true ? effortValue : undefined,
        model: hasText(selectedId) && model === currentModel ? undefined : model,
      });
    }}>
    {!models.some(model => model.model === unlistedModel) && <option value={unlistedModel}>
      {unlistedModel === "" ? fallbackLabel : unlistedModel}
    </option>}
    {models.map(model => <option key={model.model} value={model.model}>{model.displayName}</option>)}
  </select>;
};

export { ModelPicker };
