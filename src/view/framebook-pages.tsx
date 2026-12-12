import type { AppBridge } from "#src/shared/rpc";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { Connection } from "./framebook-connection";
import React from "react";
import { SidebarToggle } from "./sidebar-toggle";
import { connectFramebook } from "./framebook-connection";
import { flushSync } from "react-dom";

interface Pages {
  readonly bridge: AppBridge;
  readonly navigation: ChatWorkspace["navigation"];
}

interface Page extends Pages { readonly id: string; }

const startupDeadline = 15_000;
const loading = "Opening Framebook…";
const startupError = "Could not start Framebook. Close this tab and try again.";

const release = async (bridge: AppBridge, id: string): Promise<void> => {
  try {
    await bridge.framebookRelease({ id });
  } catch {
    // The document has closed. Its ID is never reused.
  }
};

interface EditorState {
  readonly error: string;
  readonly ready: boolean;
  readonly session: React.RefObject<Connection | null>;
}

const useEditor = (
  { bridge, id, navigation }: Page, frame: React.RefObject<HTMLIFrameElement | null>, loaded: boolean,
): EditorState => {
  const { selectTab, setSidebarOpen, setFramebookTitle } = navigation;
  const session = React.useRef<Connection | null>(null);
  const [error, setError] = React.useState("");
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    let disposed = false;
    const timer = globalThis.setTimeout(() => { setError(startupError); }, startupDeadline);
    const start = async (): Promise<void> => {
      try {
        await bridge.framebookStart({ id });
        const target = frame.current?.contentWindow;
        if (disposed || !target) { await release(bridge, id); return; }
        session.current = connectFramebook({
          activate: () => {
            // oxlint-disable-next-line node/no-sync -- React must show the editor before its modal opens.
            flushSync(() => { selectTab(id); setSidebarOpen(false); });
            frame.current?.focus();
          },
          bridge,
          error: setError,
          id,
          mounted: () => {
            globalThis.clearTimeout(timer);
            setError("");
            setReady(true);
          },
          selected: () => frame.current?.closest("main")?.hidden === false,
          title: title => { setFramebookTitle(id, title); },
        });
        session.current.attach(target);
      } catch {
        setError(startupError);
      }
    };
    if (loaded) { void start(); }
    return (): void => {
      disposed = true;
      globalThis.clearTimeout(timer);
      if (session.current) { session.current.dispose(); void release(bridge, id); }
    };
  }, [bridge, frame, id, loaded, selectTab, setFramebookTitle, setSidebarOpen]);
  return { error, ready, session };
};

const FramebookPage = (page: Page): React.ReactNode => {
  const active = page.navigation.activeTabId === page.id;
  const frame = React.useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = React.useState(false);
  const load = React.useCallback(() => { setLoaded(true); }, []);
  const { error, ready, session } = useEditor(page, frame, loaded);
  React.useEffect(() => {
    if (!ready) { return; }
    if (active) { frame.current?.focus(); }
    session.current?.focus(active);
  }, [active, ready, session]);
  return <main className="workspace framebook-page" aria-label="Framebook" hidden={!active}>
    <SidebarToggle navigation={page.navigation} />
    {error && <p className="workspace-notice" role="alert">{error}</p>}
    {!ready && !error && <output>{loading}</output>}
    <iframe title="Framebook editor" ref={frame} sandbox="allow-scripts" src="views://framebook/index.html"
      onLoad={load} hidden={!ready} />
  </main>;
};

const FramebookPages = ({ bridge, navigation }: Pages): React.ReactNode =>
  navigation.tabs.filter(tab => tab.view.kind === "framebook").map(tab =>
    <FramebookPage key={tab.id} bridge={bridge} navigation={navigation} id={tab.id} />);

export { FramebookPages };
