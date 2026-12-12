import type { EditorPort, HostPort } from "#src/shared/framebook";
import type { AppBridge } from "#src/shared/rpc";
import { createRPC } from "electrobun/view";
import { framebookPort } from "./framebook-port";
import { registerFramebook } from "./framebook-sessions";

interface Connection {
  readonly attach: (target: Pick<Window, "postMessage">) => void;
  readonly dispose: () => void;
  readonly focus: (active: boolean) => void;
}

interface Options {
  readonly bridge: AppBridge;
  readonly id: string;
  readonly activate: () => void;
  readonly error: (message: string) => void;
  readonly mounted: () => void;
  readonly selected: () => boolean;
  readonly title: (title: string) => void;
}

const editorTitle = (title: Options["title"]): {
  readonly path: (path: string | null) => void;
  readonly dirty: (value: boolean) => void;
} => {
  let name = "Untitled";
  let dirty = false;
  const update = (): void => {
    if (dirty) { title(`• Framebook · ${name}`); }
    else { title(`Framebook · ${name}`); }
  };
  return {
    dirty: (value): void => { dirty = value; update(); },
    path: (path): void => { name = path?.split("/").pop() ?? "Imported workspace"; update(); },
  };
};

type Methods = HostPort["requests"];
type EditorHandlers = {
  [Key in keyof Methods]: (params: Methods[Key]["params"]) => Promise<Methods[Key]["response"]>;
};

const editorRequests = ({ bridge, id }: Options, setPath: (path: string | null) => void):
  EditorHandlers => ({
    framebookAdd: async () => bridge.framebookAdd({ id }),
    framebookExport: async ({ frame }) => bridge.framebookExport({ frame, id }),
    framebookMenu: async ({ enabled }) => bridge.framebookMenu({ enabled, id }),
    framebookOpen: async (): ReturnType<EditorHandlers["framebookOpen"]> => {
      const result = await bridge.framebookOpen({ id });
      if (result) { setPath(result.path); }
      return result;
    },
    framebookRead: async () => bridge.framebookRead({ id }),
    framebookReveal: async ({ path }) => bridge.framebookReveal({ id, path }),
    framebookSave: async ({ frames, path }): ReturnType<EditorHandlers["framebookSave"]> => {
      const result = await bridge.framebookSave({ frames, id, path });
      if (result) { setPath(result.path); }
      return result;
    },
    framebookWrite: async ({ text }) => bridge.framebookWrite({ id, text }),
  });

const setFocus = async ({ bridge, id, error }: Options, active: boolean): Promise<void> => {
  try {
    await bridge.framebookFocus({ active, id });
  } catch {
    error("Could not change the Framebook menu.");
  }
};

const connectFramebook = (options: Options): Connection => {
  const { dirty, path } = editorTitle(options.title);
  const { port1, port2 } = new MessageChannel();
  const rpc = createRPC<HostPort, EditorPort>({
    maxRequestTime: Infinity,
    requestHandler: editorRequests(options, path),
    transport: framebookPort(port1),
  });
  let ready = false;
  const focus = (active: boolean): void => {
    if (ready && (!active || options.selected())) { void setFocus(options, active); }
  };
  const unregister = registerFramebook(options.id, {
    command: command => { if (ready && options.selected()) { rpc.send.command(command); } },
    confirm: async () => {
      if (!ready) { return true; }
      options.activate();
      try {
        return await rpc.request.confirmClose();
      } catch {
        options.error("Could not confirm the Framebook save. Keep this tab open.");
        return false;
      }
    },
  });
  rpc.addMessageListener("dirty", dirty);
  rpc.addMessageListener("ready", value => {
    ready = value;
    if (ready) { options.mounted(); focus(options.selected()); }
  });
  rpc.addMessageListener("focus", focus);
  return {
    // The sandbox has an opaque origin. Transfer only this tab’s port to its packaged document.
    attach: (target): void => { target.postMessage("framebook", "*", [port2]); },
    dispose: (): void => { unregister(); port1.close(); port2.close(); },
    focus,
  };
};

export { type Connection, connectFramebook };
