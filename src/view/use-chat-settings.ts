import { initialRevision, nextRevision } from "./revision";
import type { AppState, ChatSummary, ModelOption, NewChatDefaults } from "./snapshots";
import { hasText } from "#src/shared/text";
import type { AppBridge, ChatType, PermissionMode } from "#src/shared/rpc";
import { useCallback, useEffect, useRef, useState } from "react";
import { messageFor } from "./feed";

interface NewChatDefaultsResult {
  readonly defaultsError: string | null;
  readonly newChatDefaults: NewChatDefaults | null;
  readonly retryDefaults: () => void;
  readonly saveDefaults: (defaults: NewChatDefaults) => void;
}

interface ModelCatalogResult {
  readonly modelCatalog: ModelCatalog;
  readonly retryModels: () => void;
}

type ResolveModelSettingsResult = ReturnType<typeof resolveEffort> & {
  readonly currentModel: string;
  readonly modelOverride: string | undefined;
  readonly modelValue: string;
  readonly models: readonly ModelOption[];
  readonly selectedModel: ModelOption | undefined;
  readonly unlistedModel: string;
};

interface ResolveEffortResult {
  readonly effortValue: string;
  readonly efforts: readonly string[];
  readonly pendingEffort: string | undefined;
}

type ChatSettingsResult = ReturnType<typeof resolveModelSettings> & {
  readonly choosePermissions: (value: string) => void;
  readonly defaultsError: string | null;
  readonly modelCatalog: ModelCatalog;
  readonly newChatDefaults: NewChatDefaults | null;
  readonly newChatType: ChatType;
  readonly permissionValue: PermissionMode;
  readonly retryDefaults: () => void;
  readonly retryModels: () => void;
  readonly setOptions: (key: string, value?: ChatOptions) => void;
  readonly updateChatSettings: (changes: NewChatDefaults) => void;
};

type ChatOptions = Omit<NewChatDefaults, "type">;

const permissionLabels: Record<PermissionMode, string> = {
  ask: "Ask for Approval",
  "full-access": "Full Access",
  "read-only": "Read-only",
};

type ModelCatalog = readonly ModelOption[] | "loading" | "failed";

interface SettingsInput {
  readonly bridge: AppBridge;
  readonly account: AppState["account"];
  readonly ready: boolean;
  readonly signedIn: boolean;
  readonly selectedId?: string;
  readonly activeChat?: ChatSummary;
  readonly ashtrayPermissions?: PermissionMode;
  readonly recoveredOptions?: NewChatDefaults;
  readonly setRecoveredOptions: (options: NewChatDefaults) => void;
}

const isPermissionMode = (value: string): value is PermissionMode  => {
  return Object.hasOwn(permissionLabels, value);
};

const useNewChatDefaults = (bridge: AppBridge)  : NewChatDefaultsResult => {
  const [newChatDefaults, setNewChatDefaults] = useState<NewChatDefaults | null>(null);
const [defaultsError, setDefaultsError] = useState<string | null>(null);
const [defaultsRetry, setDefaultsRetry] = useState(initialRevision);
const defaultsWrite = useRef(initialRevision);

  useEffect(() => {
    let active = true;
    void bridge.getNewChatDefaults().then(defaults => {
      if (!active) {return;}
      setNewChatDefaults(defaults);
      setDefaultsError(null);
    }, (error: unknown) => {
      if (active) {setDefaultsError(`Could not load new chat settings. ${messageFor(error)}`);}
    });
    return (): void => { active = false; };
  }, [bridge, defaultsRetry]);

  const saveDefaults = useCallback((defaults: NewChatDefaults) => {
    setNewChatDefaults(defaults);
    setDefaultsError(null);
    defaultsWrite.current += 1;
    const write = defaultsWrite.current;
    void bridge.setNewChatDefaults(defaults).catch((error: unknown) => {
      if (write === defaultsWrite.current) {setDefaultsError(`Could not save new chat settings. ${messageFor(error)}`);}
    });
  }, [bridge]);
const retryDefaults = useCallback(() => {
    if (newChatDefaults) {saveDefaults(newChatDefaults);}
    else {setDefaultsRetry(nextRevision);}
  }, [newChatDefaults, saveDefaults]);

  return { defaultsError, newChatDefaults, retryDefaults, saveDefaults };
};

const useModelCatalog = (bridge: AppBridge, ready: boolean, signedIn: boolean)  : ModelCatalogResult => {
  const [modelCatalog, setModelCatalog] = useState<ModelCatalog>("loading");
const [modelRetry, setModelRetry] = useState(initialRevision);

  useEffect(() => {
    let active = true;
    if (ready && signedIn) {
      setModelCatalog("loading");
      void bridge.listModels().then(models => {
        if (active) {setModelCatalog(models);}
      }, () => {
        if (active) {setModelCatalog("failed");}
      });
    }
    return (): void => { active = false; };
  }, [bridge, modelRetry, ready, signedIn]);

  const retryModels = useCallback(() =>{  setModelRetry(nextRevision); }, []);
  return { modelCatalog, retryModels };
};

const resolveModelSettings = ({ catalog, selectedId, activeChat, options, newOptions }: {
  readonly catalog: ModelCatalog;
  readonly selectedId?: string;
  readonly activeChat?: ChatSummary;
  readonly options?: ChatOptions;
  readonly newOptions: NewChatDefaults | null;
})  : ResolveModelSettingsResult => {
  const catalogReady = typeof catalog !== "string";
const models = catalogReady ? catalog : [];
const defaultModel = models.find(model => model.isDefault)?.model;
const currentModel = activeChat?.model ?? "";
const preferredModel = newOptions?.model;
const usePreferredModel = !catalogReady || models.some(model => model.model === preferredModel);
const pendingModel = options?.model;
const modelOverride = pendingModel !== currentModel &&
    (!catalogReady || models.some(model => model.model === pendingModel)) ? pendingModel : undefined;
const modelValue = hasText(selectedId)
    ? modelOverride ?? currentModel
    : (usePreferredModel ? preferredModel : undefined) ?? defaultModel ?? "";
const selectedModel = models.find(model => model.model === modelValue);
let unlistedModel = modelValue;
if (hasText(selectedId) && catalogReady) { unlistedModel = currentModel; }
const reasoning = resolveEffort({
    activeChat, catalogReady, modelOverride, modelValue, options, preferredEffort: !hasText(preferredModel) || usePreferredModel ? newOptions?.effort : undefined, selectedId, selectedModel,
  });
  return { currentModel, modelOverride, modelValue, models, selectedModel, unlistedModel, ...reasoning };
};

const resolveEffort = ({
  selectedModel, catalogReady, modelValue, modelOverride, selectedId, activeChat, options, preferredEffort,
}: {
  readonly selectedModel?: ModelOption;
  readonly catalogReady: boolean;
  readonly modelValue: string;
  readonly modelOverride?: string;
  readonly selectedId?: string;
  readonly activeChat?: ChatSummary;
  readonly options?: ChatOptions;
  readonly preferredEffort?: string;
})  : ResolveEffortResult => {
  const efforts = selectedModel?.supportedReasoningEfforts ?? [];
const pendingEffort = !hasText(options?.model) || options.model === modelValue ? options?.effort : undefined;
let savedEffort: string | null | undefined = preferredEffort;
if (hasText(selectedId)) { savedEffort = pendingEffort ?? (hasText(modelOverride) ? undefined : activeChat?.reasoningEffort); }
const canUseSavedEffort = selectedModel ? efforts.includes(savedEffort ?? "") : !catalogReady || Boolean(selectedId);
const effortValue = (canUseSavedEffort ? savedEffort : undefined) ?? selectedModel?.defaultReasoningEffort ?? "";
  return { effortValue, efforts, pendingEffort };
};

const useChatSettings = ({
  bridge, account, ready, signedIn, selectedId, activeChat, ashtrayPermissions, recoveredOptions, setRecoveredOptions,
}: SettingsInput)  : ChatSettingsResult => {
  const { newChatDefaults, defaultsError, saveDefaults, retryDefaults } = useNewChatDefaults(bridge);
const { modelCatalog, retryModels } = useModelCatalog(bridge, ready, signedIn);
const [chatOptions, setChatOptions] = useState<ReadonlyMap<string, ChatOptions>>(() => new Map());
const options = hasText(selectedId) ? chatOptions.get(selectedId) : undefined;
const newOptions = recoveredOptions ?? newChatDefaults;
const model = resolveModelSettings({ activeChat, catalog: modelCatalog, newOptions, options, selectedId });
const pendingModel = options?.model;
const { currentModel } = model;

  useEffect(() => {
    if (account === "signedOut") {setChatOptions(new Map());}
  }, [account]);

  const setOptions = useCallback((key: string, value?: ChatOptions) => {
    setChatOptions(previous => {
      const next = new Map(previous);
      if (hasText(value?.model) || hasText(value?.effort) || value?.permissions) {next.set(key, value);}
      else {next.delete(key);}
      return next;
    });
  }, []);

  useEffect(() => {
    if (hasText(selectedId) && hasText(pendingModel) && pendingModel === currentModel) {
      setOptions(selectedId, { ...options, model: undefined });
    }
  }, [currentModel, options, pendingModel, selectedId, setOptions]);

  const updateChatSettings = useCallback((changes: NewChatDefaults) => {
    if (hasText(selectedId)) {
      setOptions(selectedId, { ...options, ...changes });
    } else if (recoveredOptions) {
      setRecoveredOptions({ ...recoveredOptions, ...changes });
    } else if (newChatDefaults) {
      saveDefaults({ ...newChatDefaults, ...changes });
    }
  }, [newChatDefaults, options, recoveredOptions, saveDefaults, selectedId, setOptions, setRecoveredOptions]);
const choosePermissions = useCallback((value: string) => {
    if (isPermissionMode(value)) {updateChatSettings({ permissions: value });}
  }, [updateChatSettings]);
const permissionValue = (hasText(selectedId)
    ? options?.permissions ?? ashtrayPermissions ?? activeChat?.permissions
    : newOptions?.permissions) ?? "read-only";

  return {
    ...model, choosePermissions, defaultsError, modelCatalog, newChatDefaults, newChatType: newOptions?.type ?? "chat", permissionValue, retryDefaults, retryModels, setOptions, updateChatSettings,
  };
};

export { permissionLabels, useChatSettings, type ChatOptions };
