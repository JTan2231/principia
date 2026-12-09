import type { ChatWorkspace } from "./use-chat-workspace";
import { ModelPicker } from "./model-picker";
import type { ModelSpeed } from "#src/shared/rpc";
import React from "react";
import { permissionLabels } from "./use-chat-settings";

const effortLabel = (effort: string): string => {
  if (effort === "xhigh") { return "Extra high"; }
  const words = effort.replaceAll(/[-_]/gu, " ");
  return words.replace(/^./u, first => first.toUpperCase());
};

const speedLabels: Record<ModelSpeed, string> = { fast: "Fast", normal: "Normal", ultra: "Ultra" };

const ModelControls = ({ settings, selectedId, disabled }: { readonly settings: ChatWorkspace["settings"]; readonly selectedId?: string; readonly disabled: boolean }): React.ReactNode => {
  const { efforts, effortValue, permissionValue, permissionsLocked, selectedModel, speedValue, updateChatSettings, choosePermissions } = settings;
  const handleSpeed = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const speed = selectedModel?.speeds.find(option => option === event.currentTarget.value);
    if (speed) { updateChatSettings({ speed }); }
  }, [selectedModel, updateChatSettings]);
  const handlePermissions = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => { choosePermissions(event.currentTarget.value); }, [choosePermissions]);

  const handleReasoningEffort = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => { updateChatSettings({ effort: event.target.value }); }, [updateChatSettings]);

  return <>
    <ModelPicker settings={settings} selectedId={selectedId} disabled={disabled} />
    <select className="settings-picker" aria-label="Reasoning effort" title="Reasoning effort" value={effortValue}
      disabled={disabled || efforts.length === 0}
      onChange={handleReasoningEffort}>
      {!efforts.includes(effortValue) &&
        <option value={effortValue}>{effortLabel(effortValue) || "Reasoning effort"}</option>}
      {efforts.map(effort => <option key={effort} value={effort}>{effortLabel(effort)}</option>)}
    </select>
    <select className="settings-picker" aria-label="Speed" title="Speed" value={speedValue}
      disabled={disabled || !selectedModel || selectedModel.speeds.every(speed => speed === "normal")} onChange={handleSpeed}>
      {(selectedModel?.speeds ?? [speedValue]).map(speed => <option key={speed} value={speed}>{speedLabels[speed]}</option>)}
    </select>
    <select className="settings-picker" aria-label="Permissions" title="Permissions" value={permissionValue}
      disabled={disabled || permissionsLocked} onChange={handlePermissions}>
      {Object.entries(permissionLabels).map(([value, label]: readonly [string, string]) => <option key={value} value={value}>{label}</option>)}
    </select>
  </>;
};

export { ModelControls };
