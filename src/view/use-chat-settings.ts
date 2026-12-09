import type { AppBridge, ChatType, PermissionMode } from "#src/shared/rpc";
import type { AppState, ChatSummary, NewChatDefaults } from "./snapshots";
import type { ChatOptions, ModelSettings } from "./model-settings";
import { useCallback, useEffect } from "react";
import { hasText } from "#src/shared/text";
import { resolveModelSettings } from "./model-settings";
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
  readonly composerKey?: string;
  readonly composerOptions?: NewChatDefaults;
  readonly setComposerOptions: (key: string, options: NewChatDefaults) => void;
  readonly composerProjectId?: string;
  readonly discussion?: boolean;
  readonly selectedId?: string;
  readonly activeChat?: ChatSummary;
  readonly ashtrayPermissions?: PermissionMode;
  readonly ashtrayType?: ChatType;
  readonly recoveredOptions?: NewChatDefaults;
  readonly updateRecoveredOptions: (options: NewChatDefaults) => void;
}

const isPermissionMode = (value: string): value is PermissionMode =>
  Object.hasOwn(permissionLabels, value);

type ChatSettingsResult = ModelSettings & ReturnType<typeof useModelCatalog> &
  Pick<ReturnType<typeof useNewChatDefaults>, "defaultsError" | "newChatDefaults" | "retryDefaults"> & {
    readonly canChooseChatType: boolean;
    readonly choosePermissions: (value: string) => void;
    readonly newChatReady: boolean;
    readonly newChatType: ChatType;
    readonly permissionValue: PermissionMode;
    readonly permissionsLocked: boolean;
    readonly setOptions: (key: string, value?: ChatOptions) => void;
    readonly updateChatSettings: (changes: NewChatDefaults) => void;
  };
const permissionSettings = (settings: SettingsInput & { readonly newChatType: ChatType }, options?: ChatOptions, newOptions?: NewChatDefaults): Pick<ChatSettingsResult, "permissionValue" | "permissionsLocked"> => {
  let type: ChatType | undefined = settings.newChatType;
  if (hasText(settings.selectedId)) { type = settings.ashtrayType ?? settings.activeChat?.type; }
  const permissionsLocked = type === "ashtray-observation" || settings.discussion === true || Boolean(settings.activeChat?.draftDiscussion);
  let permissionValue: PermissionMode = "read-only";
  if (!permissionsLocked) {
    permissionValue = newOptions?.permissions ?? "read-only";
    if (hasText(settings.selectedId)) {
      permissionValue = options?.permissions ?? settings.ashtrayPermissions ?? settings.activeChat?.permissions ?? "read-only";
    }
  }
  return { permissionValue, permissionsLocked };
};
const useSettingsActions = (input: SettingsInput, current: ReturnType<typeof useChatOptions>, defaults: ReturnType<typeof useNewChatDefaults>): {
  readonly updateChatSettings: (changes: NewChatDefaults) => void; readonly choosePermissions: (value: string) => void;
} => {
  const { composerKey, composerOptions, setComposerOptions, selectedId, recoveredOptions, updateRecoveredOptions } = input;
  const { setOptions, options } = current;
  const { saveDefaults, newChatDefaults } = defaults;
  useEffect(() => {
    if (hasText(composerKey) && !recoveredOptions && !composerOptions && newChatDefaults) {
      setComposerOptions(composerKey, newChatDefaults);
    }
  }, [composerKey, composerOptions, newChatDefaults, recoveredOptions, setComposerOptions]);
  const updateChatSettings = useCallback((changes: NewChatDefaults) => {
    if (hasText(selectedId)) { setOptions(selectedId, { ...options, ...changes }); }
    else if (recoveredOptions) { updateRecoveredOptions(changes); }
    else if (newChatDefaults && hasText(composerKey)) {
      const next = { ...(composerOptions ?? newChatDefaults), ...changes };
      setComposerOptions(composerKey, next);
      saveDefaults(next);
    }
  }, [composerKey, composerOptions, setComposerOptions, newChatDefaults, options, recoveredOptions, saveDefaults, selectedId, setOptions, updateRecoveredOptions]);
  const choosePermissions = useCallback((value: string) => {
    if (isPermissionMode(value)) { updateChatSettings({ permissions: value }); }
  }, [updateChatSettings]);
  return { choosePermissions, updateChatSettings };
};

const chatTypeFor = (canChooseChatType: boolean, options?: NewChatDefaults): ChatType => {
  if (!canChooseChatType) { return "chat"; }
  return options?.type ?? "chat";
};

const useChatSettings = (input: SettingsInput): ChatSettingsResult => {
  const { account, activeChat, bridge, ready, recoveredOptions, selectedId, signedIn } = input;
  const defaults = useNewChatDefaults(bridge);
  const catalog = useModelCatalog(bridge, ready, signedIn);
  const chat = useChatOptions({ account, currentModel: activeChat?.model, currentSpeed: activeChat?.speed, selectedId });
  const newOptions = recoveredOptions ?? input.composerOptions ?? defaults.newChatDefaults;
  const canChooseChatType = hasText(input.composerProjectId) && input.discussion !== true;
  const newChatType = chatTypeFor(canChooseChatType, newOptions);
  const model = resolveModelSettings({ activeChat, catalog: catalog.modelCatalog, newOptions, options: chat.options, selectedId });
  const actions = useSettingsActions(input, chat, defaults);
  return {
    ...actions, ...catalog, ...model, canChooseChatType, defaultsError: defaults.defaultsError, newChatDefaults: defaults.newChatDefaults,
    newChatReady: Boolean(defaults.newChatDefaults) || input.discussion === true,
    newChatType,
    ...permissionSettings({ ...input, newChatType }, chat.options, newOptions),
    retryDefaults: defaults.retryDefaults, setOptions: chat.setOptions,
  };
};
export { permissionLabels, useChatSettings };
