import React from "react";
import { TranscriptContent } from "./transcript-content";
import type { TranscriptProps } from "./chat-transcript-types";
import { hasText } from "#src/shared/text";
import { optionalAttribute } from "./optional-attribute";

const groupKey = (group: Readonly<Pick<HTMLDetailsElement, "closest">> & { readonly dataset: Readonly<DOMStringMap> }): string =>
  JSON.stringify([group.closest<HTMLElement>("[data-turn-id]")?.dataset.turnId, group.dataset.groupId]);

interface RegionProps extends TranscriptProps {
  readonly labelId?: string;
  readonly hidden?: boolean;
}

const TranscriptRegion = ({ workspace, openConfirmation, labelId, hidden = false }: RegionProps): React.ReactNode => {
  const { transcript, updateFollowing, restorePosition } = workspace.viewport;
  const { position: { transcript: saved }, activeTabId, selectedId } = workspace.navigation;
  const { page, chat: { pages }, live } = workspace.feeds;
  const visible = workspace.visible && !hidden;
  const ready = visible && (!hasText(selectedId) || Boolean(page));
  const toggle = React.useCallback((event: React.SyntheticEvent<HTMLElement>) => {
    const { target: group } = event;
    if (!(group instanceof globalThis.HTMLDetailsElement) || !hasText(group.dataset.groupId)) { return; }
    const key = groupKey(group);
    if (group.open === saved.expanded.current.has(key)) { return; }
    if (group.open) { saved.expanded.current.add(key); }
    else { saved.expanded.current.delete(key); }
    updateFollowing(event);
  }, [saved, updateFollowing]);

  React.useLayoutEffect(() => {
    const pane = transcript.current;
    if (!visible || !pane || (!ready && saved.reading())) { return; }
    for (const group of pane.querySelectorAll<HTMLDetailsElement>("details[data-group-id]")) {
      if (saved.expanded.current.has(groupKey(group))) { group.open = true; }
    }
    restorePosition();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- New history and live messages can replace activity groups.
  }, [live, pages, ready, restorePosition, saved, transcript, visible]);

  React.useLayoutEffect(() => {
    const pane = transcript.current;
    const observer = new globalThis.ResizeObserver(() => {
      if (transcript.current === pane && (ready || !saved.reading())) { restorePosition(); }
    });
    if (visible && pane) {
      observer.observe(pane);
      if (pane.firstElementChild) { observer.observe(pane.firstElementChild); }
    }
    return (): void => { observer.disconnect(); };
  }, [ready, restorePosition, saved, transcript, visible]);

  return <section key={activeTabId} className="transcript" ref={transcript} aria-labelledby={labelId}
    aria-label={optionalAttribute(!hasText(labelId), "Chat messages")} tabIndex={optionalAttribute(hasText(labelId), 0)}
    onScroll={updateFollowing} onToggle={toggle}>
    <TranscriptContent workspace={workspace} openConfirmation={openConfirmation} />
  </section>;
};

export { TranscriptRegion };
