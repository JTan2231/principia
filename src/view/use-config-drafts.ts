import { useCallback, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { Draft } from "./config-draft";
import type { Lifetime } from "./use-async-request";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";
import { newDraft } from "./config-draft";
import { useAsyncRequest } from "./use-async-request";

interface DraftState {
  readonly draft?: Draft;
  readonly error?: string;
  readonly setDraft: (draft: Draft) => void;
  readonly reload: () => void;
}
interface LoadError {
  readonly path: string;
  readonly message: string;
}

const loadError = (path: string, failure?: LoadError): string => {
  if (failure?.path === path) { return failure.message; }
  return "";
};
const useConfigDrafts = (bridge: AppBridge, projectId: string, path?: string): DraftState => {
  const [documents, setDocuments] = useState<ReadonlyMap<string, Draft>>(() => new Map());
  const [failure, setFailure] = useState<LoadError>();
  const key = path ?? "";
  const draft = documents.get(key);
  const setDraft = useCallback((next: Draft) => {
    setDocuments(previous => new Map(previous).set(next.document.path, next));
  }, []);
  const load = useCallback(async (signal: Lifetime): Promise<void> => {
    try {
      const document = await bridge.loadTeleteConfig({ path: key, projectId });
      if (!signal.aborted) { setFailure({ message: "", path: key }); setDraft(newDraft(document)); }
    } catch (error) {
      if (!signal.aborted) { setFailure({ message: messageFor(error), path: key }); }
    }
  }, [bridge, key, projectId, setDraft]);
  const retry = useAsyncRequest(hasText(key) && !draft, load);
  const reload = useCallback(() => {
    if (!key) { return; }
    setFailure({ message: "", path: key });
    if (!draft) { retry(); return; }
    setDocuments(previous => {
      const next = new Map(previous);
      next.delete(key);
      return next;
    });
  }, [draft, key, retry]);
  return { draft, error: loadError(key, failure), reload, setDraft };
};

export { type DraftState, useConfigDrafts };
