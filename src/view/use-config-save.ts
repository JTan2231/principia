import { useCallback, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { Draft } from "./config-draft";
import { messageFor } from "./feed";
import { newDraft } from "./config-draft";

interface SaveResult {
  readonly path: string;
  readonly commit?: string | null;
  readonly error?: string;
}
interface SaveState {
  readonly saving: boolean;
  readonly result?: SaveResult;
  readonly save: (draft: Draft) => Promise<void>;
  readonly clear: () => void;
}
interface SaveOptions {
  readonly bridge: AppBridge;
  readonly projectId: string;
  readonly setDraft: (draft: Draft) => void;
  readonly refreshPreview: () => void;
}
const useConfigSave = ({ bridge, projectId, refreshPreview, setDraft }: SaveOptions): SaveState => {
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult>();
  const clear = useCallback(() => { setResult({ path: "" }); }, []);
  const save = useCallback(async (draft: Draft): Promise<void> => {
    const { path, version } = draft.document;
    setSaving(true);
    clear();
    try {
      const { document, commit } = await bridge.saveTeleteConfig({ path, projectId, source: draft.source, version });
      setDraft({ ...newDraft(document), raw: draft.raw });
      setResult({ commit, path });
      refreshPreview();
    } catch (error) { setResult({ error: messageFor(error), path }); }
    setSaving(false);
  }, [bridge, clear, projectId, refreshPreview, setDraft]);
  return { clear, result, save, saving };
};
export { type SaveResult, useConfigSave };
