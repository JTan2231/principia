import { useCallback, useState } from "react";
import type { AppState } from "./snapshots";
import type { ChatOptions } from "./model-settings";
import type { ModelSpeed } from "#src/shared/rpc";
import { hasText } from "#src/shared/text";

type OptionsMap = Readonly<ReadonlyMap<string, ChatOptions>>;
interface ChatContext { readonly account: AppState["account"]; readonly selectedId?: string; readonly currentModel?: string | null; readonly currentSpeed?: ModelSpeed; }
const putOptions = (previous: OptionsMap, key: string, value?: ChatOptions): OptionsMap => {
  const next = new Map(previous);
  if (hasText(value?.model) || hasText(value?.effort) || value?.permissions || value?.speed) { next.set(key, value); }
  else { next.delete(key); }
  return next;
};
const acknowledged = (value: ChatOptions | undefined, current: ChatContext, key: string): ChatOptions | undefined => {
  if (!value || key !== current.selectedId) { return value; }
  if (hasText(value.model) && value.model !== current.currentModel) { return value; }
  const { effort, permissions, speed } = value;
  if (speed && speed === current.currentSpeed) { return { effort, permissions }; }
  if (hasText(value.model)) { return { effort, permissions, speed }; }
  return value;
};
const synchronizedOptions = (all: OptionsMap, current: ChatContext, previous: ChatContext): OptionsMap => {
  if (current.account === "signedOut" && previous.account !== current.account) { return new Map(); }
  const key = current.selectedId ?? "";
  const options = all.get(key);
  const remaining = acknowledged(options, current, key);
  if (remaining === options) { return all; }
  return putOptions(all, key, remaining);
};
const useChatOptions = (current: ChatContext): {
  readonly options?: ChatOptions; readonly setOptions: (key: string, value?: ChatOptions) => void;
} => {
  const [all, setAll] = useState<OptionsMap>(() => new Map());
  const [previous, setPrevious] = useState(current);
  const { account, currentModel, currentSpeed, selectedId } = current;
  const key = selectedId ?? "";
  const options = all.get(key);
  if (account !== previous.account || currentModel !== previous.currentModel || currentSpeed !== previous.currentSpeed || selectedId !== previous.selectedId) {
    setPrevious(current);
    setAll(synchronizedOptions(all, current, previous));

  }
  const setOptions = useCallback((id: string, value?: ChatOptions) => {
    setAll(stored => putOptions(stored, id, acknowledged(value, { account, currentModel, currentSpeed, selectedId }, id)));
  }, [account, currentModel, currentSpeed, selectedId]);
  return { options, setOptions };
};
export { useChatOptions };
