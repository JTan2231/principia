import type { ChatWorkspace } from "./use-chat-workspace";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const ModelPicker = ({ settings, selectedId, disabled }: {
  readonly settings: ChatWorkspace["settings"];
  readonly selectedId?: string;
  readonly disabled: boolean;
}): React.ReactNode => {
  const { modelCatalog, retryModels, modelValue, models, currentModel, unlistedModel, effortValue, updateChatSettings } = settings;
  const handleModel = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const model = event.target.value;
    const compatibleEffort = models.find(option => option.model === model)?.supportedReasoningEfforts.includes(effortValue);
    const changes: { effort?: string; model?: string } = { effort: effortValue, model };
    // oxlint-disable-next-line eslint/no-undefined -- Clear the saved override when the current model is selected.
    if (hasText(selectedId) && model === currentModel) { changes.model = undefined; }
    // oxlint-disable-next-line eslint/no-undefined -- Clear the previous model's unsupported reasoning effort.
    if (compatibleEffort !== true) { changes.effort = undefined; }
    updateChatSettings(changes);
  }, [currentModel, effortValue, models, selectedId, updateChatSettings]);

  if (modelCatalog === "failed") {
    return <button type="button" className="text-button" disabled={disabled} onClick={retryModels}>{labels.retryLoadingModels}</button>;
  }
  let fallbackLabel = "Codex default";
  if (hasText(selectedId)) { fallbackLabel = "Chat model"; }
  if (modelCatalog === "loading") { fallbackLabel = "Loading models…"; }
  return <select className="settings-picker" aria-label="Model" value={modelValue}
    disabled={disabled || models.length === 0} onChange={handleModel}>
    {!models.some(model => model.model === unlistedModel) && <option value={unlistedModel}>
      {unlistedModel || fallbackLabel}
    </option>}
    {models.map(model => <option key={model.model} value={model.model}>{model.displayName}</option>)}
  </select>;
};

export { ModelPicker };
