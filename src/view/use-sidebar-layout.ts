import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type React from "react";
import type { SidebarResize } from "./sidebar-separator";

const overlayBreakpoint = 540;
const compactBreakpoint = 720;
const minimumNavigationWidth = 200;
const maximumNavigationWidth = 420;
const navigationWidth = 256;
const compactNavigationWidth = 220;
const overlayWindowShare = 0.8;
const minimumWorkspaceWidth = 320;

const minimumDraftWidth = 320;
const minimumChatWidth = 240;
const defaultChatWidthLimit = 340;
const defaultChatWidthShare = 0.33;
const minimumDraftHeight = 250;
const minimumChatHeight = 220;
const defaultChatHeightShare = 0.5;
const compactChatHeightShare = minimumChatHeight / (minimumDraftHeight + minimumChatHeight);

const readWindowWidth = (): number => globalThis.innerWidth;
const subscribeWindowResize = (notify: () => void): (() => void) => {
  globalThis.addEventListener("resize", notify);
  return (): void => { globalThis.removeEventListener("resize", notify); };
};

const boundedSize = (size: number, min: number, max: number): number => Math.min(max, Math.max(min, size));

const useNavigationSidebarLayout = (): SidebarResize => {
  const width = useSyncExternalStore(subscribeWindowResize, readWindowWidth);
  const [preferred, setPreferred] = useState<number>();
  let max = Math.min(maximumNavigationWidth, width - minimumWorkspaceWidth);
  let defaultWidth = navigationWidth;
  if (width <= overlayBreakpoint) {
    max = Math.floor(width * overlayWindowShare);
  } else if (width <= compactBreakpoint) {
    defaultWidth = compactNavigationWidth;
  }
  const min = Math.min(minimumNavigationWidth, max);
  return { max, min, onResize: setPreferred, orientation: "vertical", size: boundedSize(preferred ?? defaultWidth, min, max) };
};

interface StageSize {
  readonly height: number;
  readonly width: number;
}

const useStageSize = (active: boolean): {
  readonly stage: React.RefObject<HTMLDivElement | null>;
  readonly size?: StageSize;
} => {
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<StageSize>();
  useLayoutEffect(() => {
    const element = stage.current;
    const measure = (): void => {
      if (!element) { return; }
      const { clientHeight: height, clientWidth: width } = element;
      if (width === 0) { return; }
      setSize(previous => {
        if (previous?.width === width && previous.height === height) { return previous; }
        return { height, width };
      });
    };
    const observer = new globalThis.ResizeObserver(measure);
    if (active && element) {
      measure();
      observer.observe(element);
    }
    return (): void => { observer.disconnect(); };
  }, [active]);
  return { size, stage };
};

const chatHeightMinimum = (height: number, showingDraft: boolean): number => {
  if (showingDraft) { return Math.min(minimumChatHeight, Math.floor(height * compactChatHeightShare)); }
  return minimumChatHeight;
};

const useDraftSidebarLayout = (active: boolean, showingDraft: boolean): {
  readonly stage: React.RefObject<HTMLDivElement | null>;
  readonly resize: SidebarResize;
} => {
  const { size: { height = 0, width = 0 } = {}, stage } = useStageSize(active);
  const [preferredWidth, setPreferredWidth] = useState<number>();
  const [preferredHeight, setPreferredHeight] = useState<number>();
  if (width >= minimumDraftWidth + minimumChatWidth) {
    const max = width - minimumDraftWidth;
    const defaultWidth = Math.min(defaultChatWidthLimit, Math.round(width * defaultChatWidthShare));
    return { resize: {
      max, min: minimumChatWidth, onResize: setPreferredWidth, orientation: "vertical",
      size: boundedSize(preferredWidth ?? defaultWidth, minimumChatWidth, max),
    }, stage };
  }
  const min = chatHeightMinimum(height, showingDraft);
  const max = Math.max(min, height - minimumDraftHeight);
  return { resize: {
    max, min, onResize: setPreferredHeight, orientation: "horizontal",
    size: boundedSize(preferredHeight ?? Math.round(height * defaultChatHeightShare), min, max),
  }, stage };
};

export { useDraftSidebarLayout, useNavigationSidebarLayout };
