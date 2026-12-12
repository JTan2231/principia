import type { ReactElement } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  addFrame,
  addStroke,
  commentFrame,
  copyItem,
  duplicateFrame,
  editable,
  moveFrame as moveToPosition,
  moveItem,
  nodeName,
  pasteItem,
  removeFrame,
  renameFrame as setFrameName,
  renameItem,
  reorderItem,
  resetFrame,
  setDrawingVisible,
  setItemVisible,
} from "../core/edit";
import { pixelDimensions, type Frame, type CaptureNode, type LayerState } from "../core/model";
import type { EditorCommand, EditorHost } from "../shared/editorHost";
import { Artboard } from "./Artboard";
import { ItemList, Inspector } from "./Panels";
import { Icon, Modal, PopupMenu, Tool } from "./controls";
import type { MenuItem, MenuSpec } from "./controls";

interface Snapshot {
  frames: Frame[];
  frameID: string | null;
  itemID: string | null;
}
const empty: Snapshot = { frames: [], frameID: null, itemID: null };
type Replacement = "save" | "discard" | "cancel";
const clipboardPrefix = "Framebook item\n";
function editsText(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.matches("input:not([type=checkbox]),textarea") || target.isContentEditable)
  );
}
const keyMod = navigator.platform.toLowerCase().includes("mac") ? "⌘" : "Ctrl+";

function editCopy(frame: Frame): Frame {
  return {
    ...frame,
    manifest: {
      ...frame.manifest,
      nodes: [...frame.manifest.nodes],
      layers: [...frame.manifest.layers],
    },
    edits: {
      ...frame.edits,
      layers: frame.edits.layers.map((l) => ({ ...l })),
      drawing: frame.edits.drawing && {
        ...frame.edits.drawing,
        strokes: [...frame.edits.drawing.strokes],
      },
    },
    images: { ...frame.images },
  };
}

function dirtySince(frames: Frame[], saved: Frame[] | null): boolean {
  if (!saved || frames.length !== saved.length) return true;
  if (frames === saved) return false;
  return frames.some((frame, i) => {
    const other = saved[i];
    if (frame === other) return false;
    return (
      frame.id !== other.id ||
      frame.name !== other.name ||
      frame.comments !== other.comments ||
      JSON.stringify(frame.edits) !== JSON.stringify(other.edits) ||
      (frame.manifest !== other.manifest &&
        JSON.stringify(frame.manifest) !== JSON.stringify(other.manifest))
    );
  });
}

function hasEdits(f: Frame): boolean {
  return (
    !!f.edits.drawing ||
    f.manifest.nodes.some((n) => n.sourceID) ||
    f.edits.layers.some(
      (layer, i) =>
        layer.offsetX ||
        layer.offsetY ||
        !layer.visible ||
        layer.name ||
        layer.id !== f.manifest.layers[i]?.id,
    )
  );
}

export function App({ host }: { host: EditorHost }): ReactElement {
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const current = useRef(snapshot);
  const saved = useRef<Frame[] | null>(empty.frames);
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const [path, setPath] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [original, setOriginal] = useState(false);
  const [bounds, setBounds] = useState(false);
  const [pen, setPen] = useState(false);
  const [zoom, setZoom] = useState(0.85);
  const [status, setStatus] = useState("Ready");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [menu, setMenu] = useState<MenuSpec | null>(null);
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState("");
  const [copied, setCopied] = useState(false);
  const [replace, setReplace] = useState(false);
  const answer = useRef<((v: Replacement) => void) | null>(null);
  const [canReadItem, setCanReadItem] = useState(false);
  const lastPaste = useRef<{ text: string; frameID: string; count: number } | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const closeHandler = useRef<() => Promise<boolean>>(async () => true);
  const closeMenu = useCallback(() => setMenu(null), []);
  const { frames, frameID, itemID } = snapshot;
  const frame = frames.find((f) => f.id === frameID);
  const item = frame?.manifest.nodes.find((n) => n.id === itemID);
  const dirty = dirtySince(frames, saved.current);
  const canPaste = !!frame && !original && canReadItem;
  const canUndo = !original && past.current.length > 0;
  const canRedo = !original && future.current.length > 0;

  function display(next: Snapshot): void {
    if (next.frameID !== current.current.frameID) {
      setOriginal(false);
      setQuery("");
    }
    current.current = next;
    setSnapshot(next);
  }
  function commit(next: Snapshot): void {
    past.current.push(current.current);
    future.current = [];
    display(next);
  }
  function choose(frameId: string, id?: string | null): void {
    const s = current.current;
    display({
      ...s,
      frameID: frameId,
      itemID: id === undefined && frameId === s.frameID ? s.itemID : (id ?? null),
    });
  }
  function changeFrame(
    id: string,
    run: (copy: Frame) => void,
    selectedID?: () => string | null,
  ): boolean {
    const s = current.current;
    const old = s.frames.find((f) => f.id === id);
    if (!old) return false;
    const next = editCopy(old);
    try {
      run(next);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
      return false;
    }
    commit({
      ...s,
      frames: s.frames.map((f) => (f.id === id ? next : f)),
      itemID: selectedID ? selectedID() : s.itemID,
    });
    return true;
  }
  function renameFrame(id: string, name: string): void {
    if (!name.trim()) return;
    const s = current.current;
    if (s.frames.find((f) => f.id === id)?.name === name) return;
    changeFrame(id, (next) => setFrameName(next, name));
  }
  function patchLayer(f: Frame, id: string, changes: Partial<LayerState>): void {
    if (original && f.id === frameID) return;
    changeFrame(f.id, (next) => {
      const target = next.edits.layers.find((l) => l.id === id);
      if (!target) return;
      if (changes.name !== undefined) renameItem(next, id, changes.name);
      if (changes.visible !== undefined) setItemVisible(next, id, changes.visible);
      if (changes.offsetX !== undefined || changes.offsetY !== undefined) {
        moveItem(
          next,
          id,
          (changes.offsetX ?? target.offsetX) - target.offsetX,
          (changes.offsetY ?? target.offsetY) - target.offsetY,
        );
      }
    });
  }
  function duplicate(f: Frame): void {
    const s = current.current;
    const copy = duplicateFrame(f),
      index = s.frames.findIndex((v) => v.id === f.id);
    const sequence = [...s.frames];
    sequence.splice(index + 1, 0, copy);
    commit({ frames: sequence, frameID: copy.id, itemID: null });
    setStatus("Duplicated " + f.name);
  }
  function remove(f: Frame): void {
    const s = current.current,
      index = s.frames.findIndex((v) => v.id === f.id);
    const sequence = [...s.frames];
    removeFrame(sequence, f.id);
    commit({
      frames: sequence,
      frameID: sequence[Math.min(index, sequence.length - 1)]?.id ?? null,
      itemID: null,
    });
    setStatus("Removed " + f.name);
  }
  function moveFrame(source: string, target: string, after: boolean): void {
    const s = current.current;
    const f = s.frames.find((f) => f.id === source);
    if (!f || source === target) return;
    const targetIndex = s.frames.findIndex((f) => f.id === target);
    const sourceIndex = s.frames.indexOf(f);
    if (targetIndex < 0) return;
    const position = targetIndex - Number(sourceIndex < targetIndex) + Number(after) + 1;
    if (sourceIndex === position - 1) return;
    const sequence = [...s.frames];
    moveToPosition(sequence, source, position);
    commit({ ...s, frames: sequence });
  }
  function history(redo: boolean): void {
    if (original || locked.current) return;
    const source = redo ? future : past,
      dest = redo ? past : future;
    const next = source.current.pop();
    if (next) {
      dest.current.push(current.current);
      display(next);
      setStatus(redo ? "Redid edit" : "Undid edit");
    }
  }
  async function run(operation: () => Promise<void>): Promise<void> {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    closeMenu();
    try {
      await operation();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function save(asCopy: boolean, showPrompt = true): Promise<boolean> {
    const sequence = current.current.frames;
    const result = await host.save(sequence, asCopy ? null : path);
    if (!result) return false;
    saved.current = sequence;
    setPath(result.path);
    setStatus("Saved " + result.path);
    if (showPrompt) {
      setCopied(false);
      setPrompt(result.prompt);
    }
    return true;
  }
  function decide(value: Replacement): void {
    setReplace(false);
    answer.current?.(value);
    answer.current = null;
  }
  async function allowReplacement(): Promise<boolean> {
    if (!dirtySince(current.current.frames, saved.current)) return true;
    if (answer.current) return false;
    const result = await new Promise<Replacement>((resolve) => {
      answer.current = resolve;
      setReplace(true);
    });
    if (result === "save") return save(false, false);
    return result === "discard";
  }
  closeHandler.current = async () => {
    if (locked.current) return false;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement) active.blur();
    locked.current = true;
    setBusy(true);
    try {
      return await allowReplacement();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  useEffect(() => host.onClose(() => closeHandler.current()), [host]);
  useEffect(() => {
    async function check(): Promise<void> {
      try {
        setCanReadItem((await host.readClipboard()).startsWith(clipboardPrefix));
      } catch {
        setCanReadItem(false);
      }
    }
    void check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [host]);
  useEffect(() => {
    document.title = "Framebook" + (dirty ? " •" : "");
  }, [dirty]);
  function fit(f: Frame): void {
    const el = scroll.current;
    if (el)
      setZoom(
        Math.max(
          0.25,
          Math.min(
            2,
            (el.clientWidth - 80) / f.manifest.size.width,
            (el.clientHeight - 96) / f.manifest.size.height,
          ),
        ),
      );
  }
  const order = frames.map((f) => f.id).join(",");
  const needsFit = useRef(true);
  useLayoutEffect(() => {
    if (!frames.length) {
      needsFit.current = true;
      return;
    }
    if (frame && needsFit.current) {
      needsFit.current = false;
      fit(frame);
    }
    const id = requestAnimationFrame(() =>
      scroll.current
        ?.querySelector<HTMLElement>('[data-frame="' + current.current.frameID + '"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
    return () => cancelAnimationFrame(id);
  }, [order]);

  function open(): void {
    void run(async () => {
      if (!(await allowReplacement())) return;
      const result = await host.open();
      if (!result) return;
      past.current = [];
      future.current = [];
      saved.current = result.path ? result.frames : null;
      setPath(result.path);
      needsFit.current = true;
      setQuery("");
      setOriginal(false);
      display({ frames: result.frames, frameID: result.frames[0]?.id ?? null, itemID: null });
      setStatus(result.path ? "Opened " + result.path : "Imported workspace");
    });
  }
  function add(): void {
    void run(async () => {
      const added = await host.add();
      if (!added) return;
      const s = current.current;
      const sequence = [...s.frames];
      addFrame(sequence, added);
      commit({ frames: sequence, frameID: added.id, itemID: null });
      setStatus("Added " + added.name);
    });
  }
  function write(asCopy = false): void {
    void run(async () => {
      await save(asCopy);
    });
  }
  function exportPNG(f: Frame): void {
    void run(async () => {
      const result = await host.exportPNG(f);
      if (result) {
        setStatus("Exported " + f.name);
        setCopied(false);
        setPrompt(result);
      }
    });
  }
  function copy(f: Frame, n: CaptureNode): void {
    void run(async () => {
      const value = copyItem(f, n.id);
      await host.writeClipboard(clipboardPrefix + JSON.stringify(value));
      setCanReadItem(true);
      lastPaste.current = null;
      setStatus("Copied " + nodeName(f, n));
    });
  }
  function paste(f: Frame, fromEvent?: string): void {
    void run(async () => {
      const text = fromEvent || (await host.readClipboard());
      if (!text.startsWith(clipboardPrefix)) {
        setCanReadItem(false);
        setStatus("The clipboard contains no Framebook item.");
        return;
      }
      const payload: ReturnType<typeof copyItem> = JSON.parse(text.slice(clipboardPrefix.length));
      if (!Array.isArray(payload.layers) || !payload.images)
        throw new Error("The clipboard item is incomplete.");
      for (const layer of payload.layers) {
        if (!layer.imageSize || layer.imageScale == null)
          throw new Error("The clipboard image size is missing.");
        const size = pixelDimensions(layer.imageSize, layer.imageScale);
        const data = Object.hasOwn(payload.images, layer.imageName) && payload.images[layer.imageName];
        if (typeof data !== "string" || !data.startsWith("data:image/png;base64,"))
          throw new Error("The clipboard PNG is missing.");
        const image = new Image();
        image.src = data;
        await image.decode();
        if (image.naturalWidth !== size.width || image.naturalHeight !== size.height) {
          throw new Error("The clipboard PNG dimensions do not match its layer.");
        }
      }
      const prev = lastPaste.current;
      const count = prev?.text === text && prev.frameID === f.id ? prev.count + 1 : 0;
      const offset = 12 * (count + Number(payload.sourceFrameID === f.id));
      let id = "";
      if (
        !changeFrame(
          f.id,
          (next) => {
            id = pasteItem(next, payload, offset);
          },
          () => id,
        )
      )
        return;
      lastPaste.current = { text, frameID: f.id, count };
      setCanReadItem(true);
      setStatus("Pasted item");
    });
  }
  function nodeActions(f: Frame, n?: CaptureNode): MenuItem[] {
    const frozen = original && frameID === f.id;
    return [
      {
        label: "Copy item",
        shortcut: keyMod + "C",
        disabled: frozen || !n || !editable(f, n),
        action: () => {
          if (n) copy(f, n);
        },
      },
      {
        label: "Paste item",
        shortcut: keyMod + "V",
        disabled: frozen || !canReadItem,
        action: () => paste(f),
      },
      ...(n?.parentID
        ? [{ label: "Select containing group", action: () => choose(f.id, n.parentID) }]
        : []),
    ];
  }
  function frameActions(f?: Frame): MenuItem[] {
    const index = f ? frames.findIndex((v) => v.id === f.id) : -1;
    return [
      {
        command: "earlier",
        label: "Earlier",
        disabled: index <= 0,
        action: () => {
          if (f) moveFrame(f.id, frames[index - 1].id, false);
        },
      },
      {
        command: "later",
        label: "Later",
        disabled: index < 0 || index >= frames.length - 1,
        action: () => {
          if (f) moveFrame(f.id, frames[index + 1].id, true);
        },
      },
      {
        command: "duplicate",
        label: "Duplicate frame",
        shortcut: keyMod + "D",
        disabled: !f,
        action: () => {
          if (f) duplicate(f);
        },
      },
      {
        command: "reset",
        label: "Reset frame edits",
        disabled: !f || (original && f.id === frameID) || !hasEdits(f),
        action: () => {
          if (f) changeFrame(f.id, resetFrame, () => null);
        },
      },
      {
        command: "delete",
        label: "Delete frame",
        disabled: !f,
        action: () => {
          if (f) remove(f);
        },
      },
    ];
  }
  function fileActions(): MenuItem[] {
    return [
      { command: "add", label: "Add frame…", shortcut: keyMod + "N", action: add },
      { command: "open", label: "Open workspace…", shortcut: keyMod + "O", action: open },
      { command: "save", label: "Save workspace…", shortcut: keyMod + "S", action: () => write() },
      {
        command: "saveAs",
        label: "Save workspace as…",
        shortcut: "⇧" + keyMod + "S",
        action: () => write(true),
      },
      {
        command: "reveal",
        label: "Reveal exports",
        disabled: !path,
        action: () => {
          if (path) void run(() => host.reveal(path));
        },
      },
      {
        command: "exportPNG",
        label: "Export selected frame PNG…",
        shortcut: "⇧" + keyMod + "E",
        disabled: !frame,
        action: () => {
          if (frame) exportPNG(frame);
        },
      },
    ];
  }
  function editActions(): MenuItem[] {
    return [
      {
        command: "undo",
        label: "Undo",
        shortcut: keyMod + "Z",
        disabled: !canUndo,
        action: () => history(false),
      },
      {
        command: "redo",
        label: "Redo",
        shortcut: "⇧" + keyMod + "Z",
        disabled: !canRedo,
        action: () => history(true),
      },
      ...(frame ? nodeActions(frame, item) : []),
    ];
  }
  const [textFocused, setTextFocused] = useState(false);
  useEffect(() => {
    const update = () => setTextFocused(editsText(document.activeElement));
    const afterBlur = () => queueMicrotask(update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", afterBlur);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", afterBlur);
    };
  }, []);
  const menuActions = [...fileActions(), ...editActions(), ...frameActions(frame)];
  const hostActions = useRef(menuActions);
  hostActions.current = menuActions;
  const blocked = busy || replace || !!error || !!prompt;
  const enabled = blocked
    ? []
    : menuActions.flatMap((i) =>
        i.command && (!i.disabled || (textFocused && (i.command === "undo" || i.command === "redo")))
          ? [i.command]
          : [],
      );
  const enabledKey = enabled.join(",");
  const hostCommand = useRef<(command: EditorCommand) => void>(() => {});
  hostCommand.current = (command) => {
    if (blocked || locked.current) return;
    const active = document.activeElement;
    if ((command === "undo" || command === "redo") && editsText(active)) {
      document.execCommand(command);
      return;
    }
    if (active instanceof HTMLInputElement) flushSync(() => active.blur());
    const action = hostActions.current.find((item) => item.command === command);
    if (action && !action.disabled) {
      closeMenu();
      action.action();
    }
  };
  useEffect(() => host.onCommand((command) => hostCommand.current(command)), [host]);
  useEffect(() => {
    void host.updateMenu(enabled).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [host, enabledKey]);
  const shortcuts = useRef<(event: KeyboardEvent) => void>(() => {});
  shortcuts.current = (e) => {
    if (
      blocked ||
      e.altKey ||
      e.shiftKey ||
      e.defaultPrevented ||
      !(e.metaKey || e.ctrlKey) ||
      editsText(e.target)
    )
      return;
    if (!frame || original) return;
    const key = e.key.toLowerCase();
    if (key === "c" && item && editable(frame, item)) {
      e.preventDefault();
      copy(frame, item);
    }
    if (key === "v") {
      e.preventDefault();
      paste(frame);
    }
  };
  const clipboardEvent = useRef<(event: ClipboardEvent) => void>(() => {});
  clipboardEvent.current = (e) => {
    if (busy || replace || error || prompt || !frame || original) return;
    if (
      e.target instanceof HTMLElement &&
      (e.target.matches("input,textarea") || e.target.isContentEditable)
    ) {
      if (e.type !== "paste") setCanReadItem(false);
      return;
    }
    if (e.type === "copy" && item && editable(frame, item) && e.clipboardData) {
      const data = copyItem(frame, item.id);
      e.clipboardData.setData("text/plain", clipboardPrefix + JSON.stringify(data));
      e.preventDefault();
      setCanReadItem(true);
      lastPaste.current = null;
      setStatus("Copied " + nodeName(frame, item));
    } else if (e.type === "paste") {
      e.preventDefault();
      paste(frame, e.clipboardData?.getData("text/plain"));
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcuts.current(e);
    const onClipboard = (e: ClipboardEvent) => clipboardEvent.current(e);
    window.addEventListener("keydown", onKey);
    for (const event of ["copy", "cut", "paste"] as const) window.addEventListener(event, onClipboard);
    return () => {
      window.removeEventListener("keydown", onKey);
      for (const event of ["copy", "cut", "paste"] as const)
        window.removeEventListener(event, onClipboard);
    };
  }, []);
  function showMenu(label: string, items: MenuItem[], el: HTMLElement): void {
    const rect = el.getBoundingClientRect();
    setMenu({ label, items, x: rect.left, y: rect.bottom + 5 });
  }
  const instruction = original
    ? "Original capture · Editing paused"
    : pen
      ? "Drag to draw · Click to make a dot"
      : "Drag an item to move it · Hold Shift to constrain movement";
  return (
    <>
      <main className="app" inert={busy || undefined}>
        <header className="app-toolbar">
          <div className="brand">
            <span className="brand-mark">
              <i />
              <b />
            </span>
            <div>
              <h1>Framebook</h1>
              <small>
                {frames.length} {frames.length === 1 ? "frame" : "frames"}
                {dirty ? " •" : ""}
              </small>
            </div>
          </div>
          <nav className="main-menu" aria-label="Application menu">
            {["File", "Edit", "Frame"].map((label) => (
              <button
                key={label}
                aria-haspopup="menu"
                onClick={(e) =>
                  showMenu(
                    label,
                    label === "File"
                      ? fileActions()
                      : label === "Edit"
                        ? editActions()
                        : frameActions(frame),
                    e.currentTarget,
                  )
                }
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="toolbar-actions">
            <Tool name="add" label="Add frame" text="Add frame" action={add} primary />
            <span className="divider" />
            <Tool name="folder" label="Open workspace" text="Open" action={open} />
            <Tool name="save" label="Save workspace" text="Save" action={() => write()} />
            <Tool
              name="exports"
              label="Reveal exports"
              text="Reveal exports"
              disabled={!path}
              action={() => {
                if (path) void run(() => host.reveal(path));
              }}
            />
          </div>
        </header>
        <div className="workspace">
          <ItemList
            frame={frame}
            selected={item}
            original={original}
            query={query}
            setQuery={setQuery}
            select={(id) => {
              if (frame) choose(frame.id, id);
            }}
            toggle={(id) => {
              const l = frame?.edits.layers.find((l) => l.id === id);
              if (frame && l) patchLayer(frame, id, { visible: !l.visible });
            }}
            toggleDrawing={() => {
              if (frame)
                changeFrame(frame.id, (f) => {
                  if (f.edits.drawing) setDrawingVisible(f, !f.edits.drawing.visible);
                });
            }}
            context={(x, y, n) => {
              if (frame) setMenu({ x, y, label: "Item actions", items: nodeActions(frame, n) });
            }}
          />
          <section className="canvas-panel" aria-label="Workspace canvas">
            <div className="canvas-tools">
              <Tool
                name="pen"
                label="Pen"
                text="Pen"
                active={pen && !original}
                disabled={!frame || original}
                action={() => setPen(!pen)}
              />
              <Tool
                name="bounds"
                label="Show all bounds"
                active={bounds}
                action={() => setBounds(!bounds)}
              />
              <Tool
                name="original"
                label="Compare original capture"
                text="Original"
                active={original}
                disabled={!frame}
                action={() => setOriginal(!original)}
              />
              <span className="spacer" />
              <Tool name="undo" label="Undo" disabled={!canUndo} action={() => history(false)} />
              <Tool name="redo" label="Redo" disabled={!canRedo} action={() => history(true)} />
              <span className="divider" />
              <Tool
                name="minus"
                label="Zoom out"
                disabled={zoom <= 0.25}
                action={() => setZoom((z) => Math.max(0.25, z - 0.1))}
              />
              <span className="zoom-value">{Math.round(zoom * 100)}%</span>
              <Tool
                name="plus"
                label="Zoom in"
                disabled={zoom >= 3}
                action={() => setZoom((z) => Math.min(3, z + 0.1))}
              />
              <Tool
                name="fit"
                label="Fit frame"
                text="Fit frame"
                disabled={!frame}
                action={() => {
                  if (frame) fit(frame);
                }}
              />
            </div>
            <div className="canvas-scroll" ref={scroll}>
              {!frames.length ? (
                <div className="start">
                  <div className="empty-frames" aria-hidden="true">
                    <i />
                    <b>
                      <Icon name="add" size={29} />
                    </b>
                  </div>
                  <h2>Add your first frame</h2>
                  <p>Import a PNG or capture, or open a saved workspace.</p>
                  <button className="primary start-button" onClick={add}>
                    <Icon name="plus" size={15} />
                    Add frame
                  </button>
                  <button className="text-action" onClick={open}>
                    Open workspace…
                  </button>
                </div>
              ) : (
                <div className="frame-strip">
                  {frames.map((f, index) => (
                    <Artboard
                      key={f.id}
                      frame={f}
                      index={index}
                      zoom={zoom}
                      selected={f.id === frameID}
                      selectedID={itemID}
                      pen={pen && !original}
                      original={original && f.id === frameID}
                      outlines={bounds}
                      select={(id) => choose(f.id, id)}
                      rename={(name) => renameFrame(f.id, name)}
                      move={(id, delta) => {
                        const l = f.edits.layers.find((l) => l.id === id);
                        if (l)
                          patchLayer(f, id, {
                            offsetX: l.offsetX + delta.x,
                            offsetY: l.offsetY + delta.y,
                          });
                      }}
                      draw={(points) =>
                        changeFrame(
                          f.id,
                          (next) => addStroke(next, points),
                          () => null,
                        )
                      }
                      reorder={(id, after) => moveFrame(id, f.id, after)}
                      actions={(x, y) =>
                        setMenu({ label: "Frame actions", x, y, items: frameActions(f) })
                      }
                      context={(x, y, n) =>
                        setMenu({ label: "Item actions", x, y, items: nodeActions(f, n) })
                      }
                    />
                  ))}
                </div>
              )}
            </div>
            <div className="canvas-note">
              <Icon name={original ? "original" : pen ? "pen" : "inspect"} size={13} />
              {frame ? instruction : "Canvas"}
            </div>
          </section>
          <Inspector
            frame={frame}
            selected={item}
            original={original}
            comments={(comments) => {
              if (frame) changeFrame(frame.id, (f) => commentFrame(f, comments));
            }}
            layerChange={(id, changes) => {
              if (frame) patchLayer(frame, id, changes);
            }}
            reorder={(forward) => {
              if (frame && item) changeFrame(frame.id, (f) => reorderItem(f, item.id, forward));
            }}
            copy={() => {
              if (frame && item) copy(frame, item);
            }}
            paste={() => {
              if (frame) paste(frame);
            }}
            canPaste={canPaste}
            select={(id) => {
              if (frame) choose(frame.id, id);
            }}
          />
        </div>
        <footer className="status" role="status">
          <Icon name="check" size={14} />
          <span>{busy ? "Working…" : status}</span>
          <span className="spacer" />
          {dirty && <span>Unsaved changes</span>}
        </footer>
      </main>
      {menu && !busy && <PopupMenu menu={menu} close={closeMenu} />}
      {error && (
        <Modal title="Framebook could not complete the action" cancel={() => setError("")}>
          <p>{error}</p>
          <div className="dialog-actions">
            <button className="primary" onClick={() => setError("")}>
              OK
            </button>
          </div>
        </Modal>
      )}
      {replace && (
        <Modal title="Save changes to this workspace?" cancel={() => decide("cancel")}>
          <p>The workspace contains unsaved changes.</p>
          <div className="dialog-actions">
            <button onClick={() => decide("cancel")}>Cancel</button>
            <button onClick={() => decide("discard")}>Discard changes</button>
            <button className="primary" onClick={() => decide("save")}>
              Save
            </button>
          </div>
        </Modal>
      )}
      {prompt && (
        <Modal title="Export prompt" cancel={() => setPrompt("")}>
          <pre>{prompt}</pre>
          <div className="dialog-actions">
            <button
              onClick={() => {
                void run(async () => {
                  await host.writeClipboard(prompt);
                  setCanReadItem(false);
                  setCopied(true);
                });
              }}
            >
              {copied ? "Copied" : "Copy prompt"}
            </button>
            <button className="primary" onClick={() => setPrompt("")}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
