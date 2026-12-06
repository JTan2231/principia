import type { AppBridge, ChatType, PermissionMode } from "#src/shared/rpc";
import type { AppState, ChatSummary, NewChatDefaults } from "./snapshots";
import type { ChatOptions, ModelSettings } from "./model-settings";
import { hasText } from "#src/shared/text";
import { resolveModelSettings } from "./model-settings";
import { useCallback } from "react";
import { useChatOptions } from "./use-chat-options";
import { useModelCatalog } from "./use-model-catalog";
import { useNewChatDefaults } from "./use-new-chat-defaults";

const permissionLabels: Record<PermissionMode, string> = {
  ask: "Ask for Approval",
  "full-access": "Full Access",
  "read-only": "Read-only",
};

interface SettingsInput {
  readonly bridge: AppBridge;
  readonly account: AppState["account"];
  readonly ready: boolean;
  readonly signedIn: boolean;
  readonly selectedId?: string;
  readonly activeChat?: ChatSummary;
  readonly ashtrayPermissions?: PermissionMode;
  readonly recoveredOptions?: NewChatDefaults;
  readonly updateRecoveredOptions: (options: NewChatDefaults) => void;
}

const isPermissionMode = (value: string): value is PermissionMode =>
  Object.hasOwn(permissionLabels, value);

type ChatSettingsResult = ModelSettings & ReturnType<typeof useModelCatalog> &
  Pick<ReturnType<typeof useNewChatDefaults>, "defaultsError" | "newChatDefaults" | "retryDefaults"> & {
    readonly choosePermissions: (value: string) => void;
    readonly newChatType: ChatType;
    readonly permissionValue: PermissionMode;
    readonly setOptions: (key: string, value?: ChatOptions) => void;
    readonly updateChatSettings: (changes: NewChatDefaults) => void;
  };
const permissionFor = (settings: SettingsInput, options?: ChatOptions, newOptions?: NewChatDefaults): PermissionMode => {
  if (hasText(settings.selectedId)) {
    return options?.permissions ?? settings.ashtrayPermissions ?? settings.activeChat?.permissions ?? "read-only";
  }
  return newOptions?.permissions ?? "read-only";
};
const useSettingsActions = (input: SettingsInput, current: ReturnType<typeof useChatOptions>, defaults: ReturnType<typeof useNewChatDefaults>): {
  readonly updateChatSettings: (changes: NewChatDefaults) => void; readonly choosePermissions: (value: string) => void;
} => {
  const { selectedId, recoveredOptions, updateRecoveredOptions } = input;
  const { setOptions, options } = current;
  const { saveDefaults, newChatDefaults } = defaults;
  const updateChatSettings = useCallback((changes: NewChatDefaults) => {
    if (hasText(selectedId)) { setOptions(selectedId, { ...options, ...changes }); }
    else if (recoveredOptions) { updateRecoveredOptions(changes); }
    else if (newChatDefaults) { saveDefaults({ ...newChatDefaults, ...changes }); }
  }, [newChatDefaults, options, recoveredOptions, saveDefaults, selectedId, setOptions, updateRecoveredOptions]);
  const choosePermissions = useCallback((value: string) => {
    if (isPermissionMode(value)) { updateChatSettings({ permissions: value }); }
  }, [updateChatSettings]);
  return { choosePermissions, updateChatSettings };
};

const useChatSettings = (input: SettingsInput): ChatSettingsResult => {
  const { account, activeChat, bridge, ready, recoveredOptions, selectedId, signedIn } = input;
  const defaults = useNewChatDefaults(bridge);
  const catalog = useModelCatalog(bridge, ready, signedIn);
  const chat = useChatOptions({ account, currentModel: activeChat?.model, selectedId });
  const newOptions = recoveredOptions ?? defaults.newChatDefaults;
  const model = resolveModelSettings({ activeChat, catalog: catalog.modelCatalog, newOptions, options: chat.options, selectedId });
  const actions = useSettingsActions(input, chat, defaults);
  return {
    ...actions, ...catalog, ...model, defaultsError: defaults.defaultsError, newChatDefaults: defaults.newChatDefaults,
    newChatType: newOptions?.type ?? "chat", permissionValue: permissionFor(input, chat.options, newOptions),
    retryDefaults: defaults.retryDefaults, setOptions: chat.setOptions,
  };
};
export { permissionLabels, useChatSettings };
