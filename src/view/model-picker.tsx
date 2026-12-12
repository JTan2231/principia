import type { ChatWorkspace } from "./use-chat-workspace";
import type { ModelSpeed } from "#src/shared/rpc";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const modelLabel = "Model";

const fallbackLabel = (loading: boolean, selectedId?: string): string => {
  if (loading) { return "Loading models…"; }
  if (hasText(selectedId)) { return "Chat model"; }
  return "Codex default";
};

const ModelPicker = ({ settings, selectedId, disabled }: {
  readonly settings: ChatWorkspace["settings"];
  readonly selectedId?: string;
  readonly disabled: boolean;
}): React.ReactNode => {
  const { modelCatalog, retryModels, modelValue, models, currentModel, unlistedModel, effortValue, speedValue, updateChatSettings } = settings;
  const handleModel = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const model = event.target.value;
    const nextModel = models.find(option => option.model === model);
    const speed = nextModel?.speeds.find(option => option === speedValue) ?? "normal";
    const changes: { effort?: string; model?: string; speed: ModelSpeed } = { effort: effortValue, model, speed };
    // oxlint-disable-next-line eslint/no-undefined -- Clear the saved override when the current model is selected.
    if (hasText(selectedId) && model === currentModel) { changes.model = undefined; }
    // oxlint-disable-next-line eslint/no-undefined -- Clear the previous model's unsupported reasoning effort.
    if (nextModel?.supportedReasoningEfforts.includes(effortValue) !== true) { changes.effort = undefined; }
    updateChatSettings(changes);
  }, [currentModel, effortValue, models, selectedId, speedValue, updateChatSettings]);

  if (modelCatalog === "failed") {
    return <button type="button" className="text-button" disabled={disabled} onClick={retryModels}>{labels.retryLoadingModels}</button>;
  }
  const picker = <select className="settings-picker" id="dialog-value" value={modelValue}
    disabled={disabled || models.length === 0} onChange={handleModel}>
    {!models.some(model => model.model === unlistedModel) && <option value={unlistedModel}>
      {unlistedModel || fallbackLabel(modelCatalog === "loading", selectedId)}
    </option>}
    {models.map(model => <option key={model.model} value={model.model}>{model.displayName}</option>)}
  </select>;
  return <label>{modelLabel}{picker}</label>;
};

export { ModelPicker };
