import type { AppBridge } from "#src/shared/rpc";
import { isConfigObject } from "./telete-field-values";
import { useConfigDrafts } from "./use-config-drafts";
import { useConfigFiles } from "./use-config-files";
import { useConfigSave } from "./use-config-save";
import { useDryRun } from "./use-dry-run";

interface EditorOptions {
  readonly bridge: AppBridge;
  readonly projectId: string;
  readonly open: boolean;
  readonly refreshPreview: () => void;
}

type EditorState = ReturnType<typeof useConfigSave> & {
  readonly files: ReturnType<typeof useConfigFiles>;
  readonly drafts: ReturnType<typeof useConfigDrafts>;
  readonly dryRun: ReturnType<typeof useDryRun>;
  readonly dirty: boolean;
  readonly valid: boolean;
};
const useEditorState = ({ bridge, projectId, open, refreshPreview }: EditorOptions): EditorState => {
  const files = useConfigFiles(bridge, projectId, open);
  const drafts = useConfigDrafts(bridge, projectId, files.path);
  const dryRun = useDryRun(bridge, projectId);
  const saveState = useConfigSave({ bridge, projectId, refreshPreview, setDraft: drafts.setDraft });
  const { draft } = drafts;
  const valid = Boolean(draft && isConfigObject(draft.source));
  const dirty = Boolean(draft && draft.source !== draft.document.source);
  return { ...saveState, dirty, drafts, dryRun, files, valid };
};

export { useEditorState };
