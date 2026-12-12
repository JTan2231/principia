import type { CaptureLayer, CaptureNode, Frame } from "#framebook/core/model";
import { copyItem, editable, nodeName, pasteItem } from "#framebook/core/edit";
import type { Editor } from "./workspace";
import type { EditorHost } from "#framebook/shared/editor-host";
import type { Files } from "./files";
import type { ItemClipboard } from "#framebook/core/edit";
import React from "react";
import { absent } from "./workspace";
import { pixelDimensions } from "#framebook/core/model";

const prefix = "Framebook item\n";
const pasteDistance = 12;
const increment = 1;

interface Paste {
  readonly text: string;
  readonly frameID: string;
  readonly count: number;
}

interface Clipboard {
  readonly canReadItem: boolean;
  readonly clear: () => void;
  readonly copy: (frame: Frame, node: CaptureNode) => void;
  readonly paste: (frame: Frame, text?: string) => void;
}

const decode = async (data: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = data;
  await image.decode();
  return image;
};

const checkImage = async (layer: CaptureLayer, images: Readonly<Record<string, string>>): Promise<void> => {
  if (!layer.imageSize || typeof layer.imageScale !== "number") {
    throw new Error("The clipboard image size is missing.");
  }
  const size = pixelDimensions(layer.imageSize, layer.imageScale);
  const data = Object.hasOwn(images, layer.imageName) && images[layer.imageName];
  if (typeof data !== "string" || !data.startsWith("data:image/png;base64,")) {
    throw new Error("The clipboard PNG is missing.");
  }
  const image = await decode(data);
  if (image.naturalWidth !== size.width || image.naturalHeight !== size.height) {
    throw new Error("The clipboard PNG dimensions do not match its layer.");
  }
};

// The core validates the layer references and frame contents before it commits a paste.
const hasClipboardFields = (value: unknown): value is ItemClipboard =>
  typeof value === "object" && value !== absent &&
  "version" in value && "rootID" in value && typeof value.rootID === "string" &&
  "sourceFrameID" in value && typeof value.sourceFrameID === "string" &&
  "layers" in value && Array.isArray(value.layers) && "nodes" in value && Array.isArray(value.nodes) &&
  "states" in value && Array.isArray(value.states) &&
  "images" in value && typeof value.images === "object" && value.images !== absent;

const readItem = async (text: string): Promise<ItemClipboard> => {
  const item: unknown = JSON.parse(text.slice(prefix.length));
  if (!hasClipboardFields(item)) { throw new Error("The clipboard item is incomplete."); }
  for (const layer of item.layers) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Decode one image at a time to bound memory use.
    await checkImage(layer, item.images);
  }
  return item;
};

const applyPaste = (editor: Editor, item: ItemClipboard, paste: Paste): boolean => {
  const offset = pasteDistance * (paste.count + Number(item.sourceFrameID === paste.frameID));
  let id = "";
  return editor.change(paste.frameID, next => {
    id = pasteItem(next, item, offset);
  }, () => id);
};

const useAvailability = (host: Readonly<EditorHost>): [boolean, (value: boolean) => void] => {
  const [available, setAvailable] = React.useState(false);
  React.useEffect(() => {
    const check = async (): Promise<void> => {
      try {
        const text = await host.readClipboard();
        setAvailable(text.startsWith(prefix));
      } catch {
        setAvailable(false);
      }
    };
    const onFocus = (): void => { void check(); };
    onFocus();
    globalThis.addEventListener("focus", onFocus);
    return (): void => { globalThis.removeEventListener("focus", onFocus); };
  }, [host]);
  return [available, setAvailable];
};

const editsText = (target: unknown): boolean => target instanceof HTMLElement &&
  (target.matches("input:not([type=checkbox]),textarea") || target.isContentEditable);

const shortcut = (editor: Editor, actions: Clipboard, event: KeyboardEvent): void => {
  const { frame, item } = editor;
  if (!frame || editor.original) { return; }
  const key = event.key.toLowerCase();
  if (key === "c" && item && editable(frame, item)) {
    event.preventDefault();
    actions.copy(frame, item);
  }
  if (key === "v") {
    event.preventDefault();
    actions.paste(frame);
  }
};

const serialize = (frame: Frame, node: CaptureNode): string =>
  `${prefix}${JSON.stringify(copyItem(frame, node.id))}`;

interface Transfer {
  readonly type: string;
  readonly target: unknown;
  readonly clipboardData: Readonly<Pick<DataTransfer, "getData" | "setData">> | null;
  readonly preventDefault: () => void;
}

interface ClipboardEvents extends Clipboard {
  readonly copied: (frame: Frame, node: CaptureNode) => void;
}

const transfer = (editor: Editor, actions: ClipboardEvents, event: Transfer): void => {
  const { frame, item } = editor;
  if (!frame || editor.original) { return; }
  const { clipboardData } = event;
  if (event.type === "copy" && item && editable(frame, item) && clipboardData) {
    clipboardData.setData("text/plain", serialize(frame, item));
    event.preventDefault();
    actions.copied(frame, item);
  } else if (event.type === "paste") {
    event.preventDefault();
    actions.paste(frame, clipboardData?.getData("text/plain"));
  }
};

const useEvents = (editor: Editor, actions: ClipboardEvents, blocked: boolean): void => {
  const onKey = React.useEffectEvent((event: KeyboardEvent): void => {
    if (blocked || event.altKey || event.shiftKey || event.defaultPrevented ||
        !(event.metaKey || event.ctrlKey) || editsText(event.target)) { return; }
    shortcut(editor, actions, event);
  });
  const onClipboard = React.useEffectEvent((event: Transfer): void => {
    if (blocked || !editor.frame || editor.original) { return; }
    const { target } = event;
    if (target instanceof HTMLElement && (target.matches("input,textarea") || target.isContentEditable)) {
      if (event.type !== "paste") { actions.clear(); }
      return;
    }
    transfer(editor, actions, event);
  });
  React.useEffect(() => {
    const events = ["copy", "cut", "paste"] as const;
    globalThis.addEventListener("keydown", onKey);
    for (const event of events) { globalThis.addEventListener(event, onClipboard); }
    return (): void => {
      globalThis.removeEventListener("keydown", onKey);
      for (const event of events) { globalThis.removeEventListener(event, onClipboard); }
    };
  }, []);
};

const nextPaste = (previous: Paste | null, text: string, frameID: string): Paste => {
  let count = 0;
  if (previous?.text === text && previous.frameID === frameID) { count = previous.count + increment; }
  return { count, frameID, text };
};

const useClipboard = (editor: Editor, host: Readonly<EditorHost>, files: Files): Clipboard => {
  const [canReadItem, setAvailable] = useAvailability(host);
  const lastPaste = React.useRef<Paste | null>(absent);
  const copied = (frame: Frame, node: CaptureNode): void => {
    setAvailable(true);
    lastPaste.current = absent;
    editor.setStatus(`Copied ${nodeName(frame, node)}`);
  };
  const copy = (frame: Frame, node: CaptureNode): void => {
    files.run(async () => {
      await host.writeClipboard(serialize(frame, node));
      copied(frame, node);
    });
  };
  const emptyClipboard = (): void => {
    setAvailable(false);
    editor.setStatus("The clipboard contains no Framebook item.");
  };
  const paste = (frame: Frame, fromEvent = ""): void => {
    files.run(async () => {
      const text = fromEvent || await host.readClipboard();
      if (!text.startsWith(prefix)) { emptyClipboard(); return; }
      const next = nextPaste(lastPaste.current, text, frame.id);
      if (!applyPaste(editor, await readItem(text), next)) { return; }
      lastPaste.current = next;
      setAvailable(true);
      editor.setStatus("Pasted item");
    });
  };
  const actions = { canReadItem, clear: (): void => { setAvailable(false); }, copied, copy, paste };
  useEvents(editor, actions, files.blocked);
  return actions;
};

export { editsText, useClipboard };
export type { Clipboard };
