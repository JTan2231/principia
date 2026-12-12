import type { EditorCommand, EditorHost } from "#framebook/shared/editor-host";
import type { EditorPort, HostPort } from "#src/shared/framebook";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Frame } from "#framebook/core/model";
import { createRPC } from "electrobun/view";
import { framebookPort } from "./framebook-port";
import { mountEditor } from "#framebook/frontend/mount";

const connectEditor = (port: Readonly<MessagePort>): EditorHost => {
  const close: { check?: () => Promise<boolean> } = {};
  const rpc = createRPC<EditorPort, HostPort>({
    maxRequestTime: Infinity,
    requestHandler: { confirmClose: async () => close.check?.() ?? false },
    transport: framebookPort(port),
  });
  const { request, send } = rpc;
  // Framebook publishes its unsaved indicator in the document title. Its close handler makes the save decision.
  const title = new MutationObserver(() => { send.dirty(document.title.includes("•")); });
  title.observe(document.head, { characterData: true, childList: true, subtree: true });
  globalThis.addEventListener("focus", () => { send.focus(true); });
  globalThis.addEventListener("blur", () => { send.focus(false); });
  return {
    add: request.framebookAdd,
    exportPNG: async (frame: DeepReadonly<Frame>) => request.framebookExport({ frame }),
    onClose: handler => {
      close.check = handler;
      send.ready(true);
      return () => { delete close.check; title.disconnect(); send.ready(false); };
    },
    onCommand: handler => {
      rpc.addMessageListener("command", handler);
      return () => { rpc.removeMessageListener("command", handler); };
    },
    open: request.framebookOpen,
    readClipboard: request.framebookRead,
    reveal: async path => request.framebookReveal({ path }),
    save: async (frames: DeepReadonly<Frame[]>, path) => request.framebookSave({ frames, path }),
    updateMenu: async (enabled: readonly EditorCommand[]) => request.framebookMenu({ enabled }),
    writeClipboard: async text => request.framebookWrite({ text }),
  };
};

interface PortMessage {
  readonly source: unknown;
  readonly data: unknown;
  readonly ports: readonly Readonly<MessagePort>[];
}

const mount = (event: PortMessage): void => {
  const port = event.ports.at(0);
  if (event.source !== globalThis.parent || event.data !== "framebook" || !port) { return; }
  globalThis.removeEventListener("message", mount);
  const element = document.querySelector<HTMLElement>("#root");
  if (!element) { throw new Error("Missing Framebook editor element."); }
  const editor = mountEditor(element, connectEditor(port));
  globalThis.addEventListener("pagehide", () => { editor.unmount(); port.close(); }, { once: true });
};

globalThis.addEventListener("message", mount);
