import { useCallback, useState } from "react";
import type { AppState } from "./snapshots";
import type { ChatOptions } from "./model-settings";
import { hasText } from "#src/shared/text";

type OptionsMap = Readonly<ReadonlyMap<string, ChatOptions>>;
interface ChatContext { readonly account: AppState["account"]; readonly selectedId?: string; readonly currentModel?: string | null; }
const putOptions = (previous: OptionsMap, key: string, value?: ChatOptions): OptionsMap => {
  const next = new Map(previous);
  if (hasText(value?.model) || hasText(value?.effort) || value?.permissions) { next.set(key, value); }
  else { next.delete(key); }
  return next;
};
const acknowledged = (value: ChatOptions | undefined, current: ChatContext, key: string): ChatOptions | undefined => {
  if (key === current.selectedId && value && hasText(value.model) && value.model === current.currentModel) {
    return { effort: value.effort, permissions: value.permissions };
  }
  return value;
};
const synchronizedOptions = (all: OptionsMap, current: ChatContext, previous: ChatContext): OptionsMap => {
  if (current.account === "signedOut" && previous.account !== current.account) { return new Map(); }
  const key = current.selectedId ?? "";
  const options = all.get(key);
  if (hasText(options?.model) && options.model === current.currentModel) {
    return putOptions(all, key, acknowledged(options, current, key));
  }
  return all;
};
const useChatOptions = (current: ChatContext): {
  readonly options?: ChatOptions; readonly setOptions: (key: string, value?: ChatOptions) => void;
} => {
  const [all, setAll] = useState<OptionsMap>(() => new Map());
  const [previous, setPrevious] = useState(current);
  const { account, currentModel, selectedId } = current;
  const key = selectedId ?? "";
  const options = all.get(key);
  if (account !== previous.account || currentModel !== previous.currentModel || selectedId !== previous.selectedId) {
    setPrevious(current);
    setAll(synchronizedOptions(all, current, previous));

  }
  const setOptions = useCallback((id: string, value?: ChatOptions) => {
    setAll(stored => putOptions(stored, id, acknowledged(value, { account, currentModel, selectedId }, id)));
  }, [account, currentModel, selectedId]);
  return { options, setOptions };
};
export { useChatOptions };
