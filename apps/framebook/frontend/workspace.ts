import type { CaptureNode, Frame, LayerState, Workspace } from "#framebook/core/model";
import {
  addFrame,
  duplicateFrame,
  moveFrame,
  moveItem,
  removeFrame,
  renameItem,
  setItemVisible,
} from "#framebook/core/edit";
import type { OpenDocument } from "#framebook/shared/editor-host";
import React from "react";
import { isDefined } from "#src/shared/optional";

// The editor host uses null for an empty selection or a workspace without a path.
// oxlint-disable-next-line unicorn/no-null
const absent = null;
const firstPosition = 1;
const missingIndex = -1;

interface Snapshot {
  readonly frames: Workspace;
  readonly frameID: string | null;
  readonly itemID: string | null;
}
const empty: Snapshot = { frameID: absent, frames: [], itemID: absent };

const editCopy = (frame: Frame): Frame => ({
  ...frame,
  edits: {
    ...frame.edits,
    drawing: frame.edits.drawing && {
      ...frame.edits.drawing,
      strokes: [...frame.edits.drawing.strokes],
    },
    layers: frame.edits.layers.map(layer => ({ ...layer })),
  },
  images: { ...frame.images },
  manifest: {
    ...frame.manifest,
    layers: [...frame.manifest.layers],
    nodes: [...frame.manifest.nodes],
  },
});

const dirtySince = (frames: readonly Frame[], saved: readonly Frame[] | null): boolean => {
  if (!saved || frames.length !== saved.length) { return true; }
  if (frames === saved) { return false; }
  return frames.some((frame, index) => {
    const other = saved[index];
    if (frame === other) { return false; }
    return (
      frame.id !== other.id ||
      frame.name !== other.name ||
      frame.comments !== other.comments ||
      JSON.stringify(frame.edits) !== JSON.stringify(other.edits) ||
      (frame.manifest !== other.manifest &&
        JSON.stringify(frame.manifest) !== JSON.stringify(other.manifest))
    );
  });
};

const hasEdits = (frame: Frame): boolean =>
  Boolean(frame.edits.drawing) ||
  frame.manifest.nodes.some(node => Boolean(node.sourceID)) ||
  frame.edits.layers.some((layer, index) =>
    Boolean(layer.offsetX || layer.offsetY || !layer.visible || layer.name) ||
    layer.id !== frame.manifest.layers[index]?.id);

const patch = (next: Frame, id: string, changes: Readonly<Partial<LayerState>>): void => {
  const target = next.edits.layers.find(layer => layer.id === id);
  if (!target) { return; }
  if (typeof changes.name === "string") { renameItem(next, id, changes.name); }
  if (typeof changes.visible === "boolean") { setItemVisible(next, id, changes.visible); }
  if (typeof changes.offsetX === "number" || typeof changes.offsetY === "number") {
    moveItem(
      next, id,
      (changes.offsetX ?? target.offsetX) - target.offsetX,
      (changes.offsetY ?? target.offsetY) - target.offsetY,
    );
  }
};

interface Edits {
  readonly current: () => Snapshot;
  readonly display: (next: Snapshot) => void;
  readonly commit: (next: Snapshot) => void;
  readonly status: (message: string) => void;
  readonly failed: (error: unknown) => void;
}

interface FrameActions {
  readonly append: (added: Frame) => void;
  readonly change: (id: string, run: (next: Frame) => void, selectedID?: () => string | null) => boolean;
  readonly choose: (frameID: string, id?: string | null) => void;
  readonly duplicate: (frame: Frame) => void;
  readonly move: (source: string, target: string, after: boolean) => void;
  readonly remove: (frame: Frame) => void;
}

const replace = (snapshot: Snapshot, next: Frame, itemID: string | null): Snapshot => {
  const frames = [...snapshot.frames];
  frames[frames.findIndex(frame => frame.id === next.id)] = next;
  return { ...snapshot, frames, itemID };
};

const changeFrame = ({ current, failed, commit }: Pick<Edits, "current" | "failed" | "commit">): FrameActions["change"] =>
  (id, run, selectedID = (): string | null => current().itemID): boolean => {
    const old = current().frames.find(frame => frame.id === id);
    if (!old) { return false; }
    try {
      const next = editCopy(old);
      run(next);
      commit(replace(current(), next, selectedID()));
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  };

const frameActions = ({ current, display, commit, status, failed }: Edits): FrameActions => ({
  append: (added): void => {
    const frames = [...current().frames];
    addFrame(frames, added);
    commit({ frameID: added.id, frames, itemID: absent });
    status(`Added ${added.name}`);
  },
  change: changeFrame({ commit, current, failed }),
  choose: (frameID, id): void => {
    const snapshot = current();
    let itemID = id ?? absent;
    if (!isDefined(id) && frameID === snapshot.frameID) { ({ itemID } = snapshot); }
    display({ ...snapshot, frameID, itemID });
  },
  duplicate: (frame): void => {
    const frames = [...current().frames];
    const copy = duplicateFrame(frame);
    const index = frames.findIndex(other => other.id === frame.id);
    frames.splice(index + firstPosition, 0, copy);
    commit({ frameID: copy.id, frames, itemID: absent });
    status(`Duplicated ${frame.name}`);
  },
  move: (source, target, after): void => {
    const frames = [...current().frames];
    const sourceIndex = frames.findIndex(frame => frame.id === source);
    const targetIndex = frames.findIndex(frame => frame.id === target);
    if (sourceIndex === missingIndex || targetIndex === missingIndex || source === target) { return; }
    const index = targetIndex - Number(sourceIndex < targetIndex) + Number(after);
    if (sourceIndex === index) { return; }
    moveFrame(frames, source, index + firstPosition);
    commit({ ...current(), frames });
  },
  remove: (frame): void => {
    const frames = [...current().frames];
    const index = frames.findIndex(other => other.id === frame.id);
    removeFrame(frames, frame.id);
    const frameID = frames[Math.min(index, frames.length - firstPosition)]?.id ?? absent;
    commit({ frameID, frames, itemID: absent });
    status(`Removed ${frame.name}`);
  },
});

interface Editor extends FrameActions, Snapshot {
  readonly current: () => Snapshot;
  readonly dirty: boolean;
  readonly isDirty: () => boolean;
  readonly frame?: Frame;
  readonly item?: CaptureNode;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly load: (result: OpenDocument) => void;
  readonly saved: (frames: readonly Frame[]) => void;
  readonly patchLayer: (frame: Frame, id: string, changes: Readonly<Partial<LayerState>>) => void;
  readonly original: boolean;
  readonly setOriginal: (value: boolean) => void;
  readonly query: string;
  readonly setQuery: (value: string) => void;
  readonly status: string;
  readonly setStatus: (value: string) => void;
  readonly error: string;
  readonly setError: (value: string) => void;
  readonly failed: (error: unknown) => void;
}

const useMessages = (): Pick<Editor, "status" | "setStatus" | "error" | "setError" | "failed"> => {
  const [status, setStatus] = React.useState("Ready");
  const [error, setError] = React.useState("");
  const failed = React.useCallback((reason: unknown): void => {
    if (reason instanceof Error) { setError(reason.message); }
    else { setError(String(reason)); }
  }, []);
  return { error, failed, setError, setStatus, status };
};

const useSelection = (): Pick<Editor, "original" | "setOriginal" | "query" | "setQuery"> => {
  const [original, setOriginal] = React.useState(false);
  const [query, setQuery] = React.useState("");
  return { original, query, setOriginal, setQuery };
};

const useHistory = (reset: () => void, status: (message: string) => void): Pick<Editor,
  "canUndo" | "canRedo" | "load" | "undo" | "redo" | "saved" | "current" | "dirty" | "isDirty"
> & Pick<Edits, "commit" | "display"> & Snapshot => {
  // Blur can commit a field just before a host command. Read the latest edit synchronously.
  const latest = React.useRef(empty);
  const past = React.useRef<Snapshot[]>([]);
  const future = React.useRef<Snapshot[]>([]);
  const [saved, setSaved] = React.useState<readonly Frame[] | null>(empty.frames);
  const [view, setView] = React.useState({ ...empty, canRedo: false, canUndo: false });
  const display = (next: Snapshot): void => {
    if (next.frameID !== latest.current.frameID) { reset(); }
    latest.current = next;
    setView({ ...next, canRedo: future.current.length > 0, canUndo: past.current.length > 0 });
  };
  const step = (source: React.RefObject<Snapshot[]>, dest: React.RefObject<Snapshot[]>, message: string): void => {
    const next = source.current.pop();
    if (next) {
      dest.current.push(latest.current);
      display(next);
      status(message);
    }
  };
  return {
    ...view,
    commit: (next): void => {
      past.current.push(latest.current);
      future.current = [];
      display(next);
    },
    current: () => latest.current,
    dirty: dirtySince(view.frames, saved),
    display,
    isDirty: () => dirtySince(latest.current.frames, saved),
    load: (result): void => {
      past.current = [];
      future.current = [];
      if (result.path === absent) { setSaved(absent); }
      else { setSaved(result.frames); }
      reset();
      display({ frameID: result.frames[0]?.id ?? absent, frames: result.frames, itemID: absent });
    },
    redo: (): void => { step(future, past, "Redid edit"); },
    saved: setSaved,
    undo: (): void => { step(past, future, "Undid edit"); },
  };
};

const useWorkspace = (): Editor => {
  const messages = useMessages();
  const selection = useSelection();
  const history = useHistory(() => {
    selection.setOriginal(false);
    selection.setQuery("");
  }, messages.setStatus);
  const frame = history.frames.find(candidate => candidate.id === history.frameID);
  const item = frame?.manifest.nodes.find(node => node.id === history.itemID);
  const actions = frameActions({ ...history, failed: messages.failed, status: messages.setStatus });
  return {
    ...history, ...actions, ...messages, ...selection,
    canRedo: !selection.original && history.canRedo,
    canUndo: !selection.original && history.canUndo,
    frame, item,
    patchLayer: (target, id, changes): void => {
      if (selection.original && target.id === history.frameID) { return; }
      actions.change(target.id, next => { patch(next, id, changes); });
    },
  };
};

export { absent, hasEdits, useWorkspace };
export type { Editor };
