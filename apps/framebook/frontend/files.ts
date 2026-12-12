import type { Editor } from "./workspace";
import type { EditorHost } from "#framebook/shared/editor-host";
import type { Frame } from "#framebook/core/model";
import React from "react";
import { absent } from "./workspace";

type Replacement = "save" | "discard" | "cancel";
interface Files {
  readonly add: () => void;
  readonly open: () => void;
  readonly save: () => void;
  readonly saveAs: () => void;
  readonly reveal: () => void;
  readonly exportPNG: () => void;
  readonly busy: boolean;
  readonly blocked: boolean;
  readonly locked: () => boolean;
  readonly path: string | null;
  readonly prompt: string;
  readonly copied: boolean;
  readonly copyPrompt: (copied: () => void) => void;
  readonly closePrompt: () => void;
  readonly replace: boolean;
  readonly decide: (value: Replacement) => void;
  readonly run: (operation: () => Promise<void>) => void;
}
interface Session {
  readonly host: Readonly<EditorHost>;
  readonly editor: Editor;
  readonly closeMenu: () => void;
  readonly fitNext: () => void;
}

const useOperations = ({ editor, closeMenu }: Session): Pick<Files, "run" | "busy" | "locked"> & {
  readonly confirm: (operation: () => Promise<boolean>) => Promise<boolean>;
} => {
  const lock = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const confirm = async (operation: () => Promise<boolean>): Promise<boolean> => {
    if (lock.current) { return false; }
    lock.current = true;
    setBusy(true);
    try {
      return await operation();
    } catch (error) {
      editor.failed(error);
      return false;
    // oxlint-disable-next-line react/todo -- Always release the operation lock, including on cancellation.
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const run = (operation: () => Promise<void>): void => {
    void confirm(async () => {
      closeMenu();
      await operation();
      return true;
    });
  };
  return { busy, confirm, locked: () => lock.current, run };
};

const useReplacement = (editor: Editor, save: () => Promise<boolean>): Pick<Files, "replace" | "decide"> & {
  readonly allow: () => Promise<boolean>;
} => {
  const [replace, setReplace] = React.useState(false);
  const answer = React.useRef<((value: Replacement) => void) | null>(absent);
  const decide = (value: Replacement): void => {
    setReplace(false);
    answer.current?.(value);
    answer.current = absent;
  };
  const allow = async (): Promise<boolean> => {
    if (!editor.isDirty()) { return true; }
    if (answer.current) { return false; }
    // oxlint-disable-next-line promise/avoid-new -- The save dialog resolves the pending close or open request.
    const result = await new Promise<Replacement>(resolve => {
      answer.current = resolve;
      setReplace(true);
    });
    if (result === "save") { return save(); }
    return result === "discard";
  };
  return { allow, decide, replace };
};

const useClose = (host: Readonly<EditorHost>, operations: ReturnType<typeof useOperations>, allow: () => Promise<boolean>): void => {
  const onClose = React.useEffectEvent(async (): Promise<boolean> => {
    if (operations.locked()) { return false; }
    const active = document.activeElement;
    if (active instanceof HTMLInputElement) { active.blur(); }
    return operations.confirm(allow);
  });
  React.useEffect(() => host.onClose(onClose), [host]);
};

const usePrompt = ({ host }: Session, run: Files["run"]): Pick<Files, "prompt" | "copied" | "closePrompt" | "copyPrompt"> & {
  readonly show: (value: string) => void;
} => {
  const [prompt, setPrompt] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  return {
    closePrompt: (): void => { setPrompt(""); },
    copied,
    copyPrompt: (onCopy): void => {
      run(async () => {
        await host.writeClipboard(prompt);
        onCopy();
        setCopied(true);
      });
    },
    prompt,
    show: (value): void => {
      setCopied(false);
      setPrompt(value);
    },
  };
};

const exportPNG = async (
  { editor, host }: Session, frame: Frame, show: (value: string) => void,
): Promise<void> => {
  const result = await host.exportPNG(frame);
  if (result !== absent && result.length > 0) {
    editor.setStatus(`Exported ${frame.name}`);
    show(result);
  }
};

const openMessage = (path: string | null): string => {
  if (path === absent) { return "Imported workspace"; }
  return `Opened ${path}`;
};

const openWorkspace = async ({ editor, fitNext, host }: Session, allow: () => Promise<boolean>, setPath: (path: string | null) => void): Promise<void> => {
  if (!await allow()) { return; }
  const result = await host.open();
  if (!result) { return; }
  setPath(result.path);
  fitNext();
  editor.load(result);
  editor.setStatus(openMessage(result.path));
};

const useFiles = (session: Session): Files => {
  const { host, editor } = session;
  const [path, setPath] = React.useState<string | null>(absent);
  const operations = useOperations(session);
  const prompt = usePrompt(session, operations.run);
  const save = async (destination: string | null, show = true): Promise<boolean> => {
    const { frames } = editor.current();
    const result = await host.save(frames, destination);
    if (!result) { return false; }
    editor.saved(frames);
    setPath(result.path);
    editor.setStatus(`Saved ${result.path}`);
    if (show) { prompt.show(result.prompt); }
    return true;
  };
  const replacement = useReplacement(editor, async () => save(path, false));
  useClose(host, operations, replacement.allow);
  return {
    ...operations, ...prompt, ...replacement,
    add: (): void => {
      operations.run(async () => {
        const added = await host.add();
        if (added) { editor.append(added); }
      });
    },
    blocked: operations.busy || replacement.replace || Boolean(editor.error || prompt.prompt),
    exportPNG: (): void => {
      const { frame } = editor;
      if (frame) { operations.run(async () => exportPNG(session, frame, prompt.show)); }
    },
    open: (): void => { operations.run(async () => openWorkspace(session, replacement.allow, setPath)); },
    path,
    reveal: (): void => { if (path !== absent) { operations.run(async () => host.reveal(path)); } },
    save: (): void => { operations.run(async () => { await save(path); }); },
    saveAs: (): void => { operations.run(async () => { await save(absent); }); },
  };
};

export { useFiles };
export type { Files };
