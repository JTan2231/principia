import { useCallback, useEffect, useRef, useState } from "react";
import type { AppBridge, AppState, ChatSummary, ModelOption, NewChatDefaults, PermissionMode } from "../shared/rpc";
import { messageFor } from "./feed";

export type ChatOptions = Omit<NewChatDefaults, "type">;

export const permissionLabels: Record<PermissionMode, string> = {
  "read-only": "Read-only",
  ask: "Ask for Approval",
  "full-access": "Full Access",
};

type ModelCatalog = ModelOption[] | "loading" | "failed";

type SettingsInput = {
  bridge: AppBridge;
  account: AppState["account"];
  ready: boolean;
  signedIn: boolean;
  selectedId?: string;
  activeChat?: ChatSummary;
  ashtrayPermissions?: PermissionMode;
  recoveredOptions?: NewChatDefaults;
  setRecoveredOptions: (options: NewChatDefaults) => void;
};

function isPermissionMode(value: string): value is PermissionMode {
  return Object.hasOwn(permissionLabels, value);
}

function useNewChatDefaults(bridge: AppBridge) {
  const [newChatDefaults, setNewChatDefaults] = useState<NewChatDefaults | null>(null);
  const [defaultsError, setDefaultsError] = useState<string | null>(null);
  const [defaultsRetry, setDefaultsRetry] = useState(0);
  const defaultsWrite = useRef(0);

  useEffect(() => {
    let active = true;
    void bridge.getNewChatDefaults().then(defaults => {
      if (!active) return;
      setNewChatDefaults(defaults);
      setDefaultsError(null);
    }, (error: unknown) => {
      if (active) setDefaultsError(`Could not load new chat settings. ${messageFor(error)}`);
    });
    return () => { active = false; };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A retry starts a new bridge request.
  }, [bridge, defaultsRetry]);

  const saveDefaults = useCallback((defaults: NewChatDefaults) => {
    setNewChatDefaults(defaults);
    setDefaultsError(null);
    defaultsWrite.current += 1;
    const write = defaultsWrite.current;
    void bridge.setNewChatDefaults(defaults).catch((error: unknown) => {
      if (write === defaultsWrite.current) setDefaultsError(`Could not save new chat settings. ${messageFor(error)}`);
    });
  }, [bridge]);

  const retryDefaults = useCallback(() => {
    if (newChatDefaults) saveDefaults(newChatDefaults);
    else setDefaultsRetry(value => value + 1);
  }, [newChatDefaults, saveDefaults]);

  return { newChatDefaults, defaultsError, saveDefaults, retryDefaults };
}

function useModelCatalog(bridge: AppBridge, ready: boolean, signedIn: boolean) {
  const [modelCatalog, setModelCatalog] = useState<ModelCatalog>("loading");
  const [modelRetry, setModelRetry] = useState(0);

  useEffect(() => {
    let active = true;
    if (ready && signedIn) {
      // oxlint-disable-next-line react/set-state-in-effect -- Clear the stale model list before requesting the current account's models.
      setModelCatalog("loading");
      void bridge.listModels().then(models => {
        if (active) setModelCatalog(models);
      }, () => {
        if (active) setModelCatalog("failed");
      });
    }
    return () => { active = false; };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A retry requests the catalog again for this account.
  }, [bridge, modelRetry, ready, signedIn]);

  const retryModels = useCallback(() => setModelRetry(value => value + 1), []);
  return { modelCatalog, retryModels };
}

function resolveModelSettings({ catalog, selectedId, activeChat, options, newOptions }: {
  catalog: ModelCatalog;
  selectedId?: string;
  activeChat?: ChatSummary;
  options?: ChatOptions;
  newOptions: NewChatDefaults | null;
}) {
  const catalogReady = Array.isArray(catalog);
  const models = catalogReady ? catalog : [];
  const defaultModel = models.find(model => model.isDefault)?.model;
  const currentModel = activeChat?.model ?? "";
  const preferredModel = newOptions?.model;
  const usePreferredModel = !catalogReady || models.some(model => model.model === preferredModel);
  const pendingModel = options?.model;
  const modelOverride = pendingModel !== currentModel &&
    (!catalogReady || models.some(model => model.model === pendingModel)) ? pendingModel : undefined;
  const modelValue = selectedId
    ? modelOverride ?? currentModel
    : (usePreferredModel ? preferredModel : undefined) ?? defaultModel ?? "";
  const selectedModel = models.find(model => model.model === modelValue);
  const unlistedModel = selectedId && catalogReady ? currentModel : modelValue;
  const reasoning = resolveEffort({
    selectedModel, catalogReady, modelValue, modelOverride, selectedId, activeChat, options,
    preferredEffort: !preferredModel || usePreferredModel ? newOptions?.effort : undefined,
  });
  return { models, currentModel, modelOverride, modelValue, selectedModel, unlistedModel, ...reasoning };
}

function resolveEffort({
  selectedModel, catalogReady, modelValue, modelOverride, selectedId, activeChat, options, preferredEffort,
}: {
  selectedModel?: ModelOption;
  catalogReady: boolean;
  modelValue: string;
  modelOverride?: string;
  selectedId?: string;
  activeChat?: ChatSummary;
  options?: ChatOptions;
  preferredEffort?: string;
}) {
  const efforts = selectedModel?.supportedReasoningEfforts ?? [];
  const pendingEffort = !options?.model || options.model === modelValue ? options?.effort : undefined;
  const savedEffort = selectedId
    ? pendingEffort ?? (modelOverride ? undefined : activeChat?.reasoningEffort)
    : preferredEffort;
  const canUseSavedEffort = selectedModel ? efforts.includes(savedEffort ?? "") : !catalogReady || Boolean(selectedId);
  const effortValue = (canUseSavedEffort ? savedEffort : undefined) ?? selectedModel?.defaultReasoningEffort ?? "";
  return { efforts, pendingEffort, effortValue };
}

export function useChatSettings({
  bridge, account, ready, signedIn, selectedId, activeChat, ashtrayPermissions, recoveredOptions, setRecoveredOptions,
}: SettingsInput) {
  const { newChatDefaults, defaultsError, saveDefaults, retryDefaults } = useNewChatDefaults(bridge);
  const { modelCatalog, retryModels } = useModelCatalog(bridge, ready, signedIn);
  const [chatOptions, setChatOptions] = useState(() => new Map<string, ChatOptions>());
  const options = selectedId ? chatOptions.get(selectedId) : undefined;
  const newOptions = recoveredOptions ?? newChatDefaults;
  const model = resolveModelSettings({ catalog: modelCatalog, selectedId, activeChat, options, newOptions });
  const pendingModel = options?.model;
  const { currentModel } = model;

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- A bridge sign-out invalidates this account's temporary chat options.
    if (account === "signedOut") setChatOptions(new Map());
  }, [account]);

  const setOptions = useCallback((key: string, value?: ChatOptions) => {
    setChatOptions(previous => {
      const next = new Map(previous);
      if (value?.model || value?.effort || value?.permissions) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }, []);

  useEffect(() => {
    if (selectedId && pendingModel && pendingModel === currentModel) {
      // oxlint-disable-next-line react/set-state-in-effect -- The saved chat model now includes the pending option.
      setOptions(selectedId, { ...options, model: undefined });
    }
  }, [currentModel, options, pendingModel, selectedId, setOptions]);

  const updateChatSettings = useCallback((changes: NewChatDefaults) => {
    if (selectedId) {
      setOptions(selectedId, { ...options, ...changes });
    } else if (recoveredOptions) {
      setRecoveredOptions({ ...recoveredOptions, ...changes });
    } else if (newChatDefaults) {
      saveDefaults({ ...newChatDefaults, ...changes });
    }
  }, [newChatDefaults, options, recoveredOptions, saveDefaults, selectedId, setOptions, setRecoveredOptions]);

  const choosePermissions = useCallback((value: string) => {
    if (isPermissionMode(value)) updateChatSettings({ permissions: value });
  }, [updateChatSettings]);

  const permissionValue = (selectedId
    ? options?.permissions ?? ashtrayPermissions ?? activeChat?.permissions
    : newOptions?.permissions) ?? "read-only";

  return {
    ...model, modelCatalog, retryModels, newChatDefaults, defaultsError, retryDefaults,
    newChatType: newOptions?.type ?? "chat", permissionValue, setOptions, updateChatSettings, choosePermissions,
  };
}
