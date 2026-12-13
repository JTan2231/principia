import type { ChatPage } from "./snapshots";
import { hasText } from "#src/shared/text";

interface ReadingPosition {
  readonly turn?: string;
  readonly message?: string;
  readonly offset: number;
  readonly turnOffset: number;
  readonly previous?: string;
  readonly next?: string;
  readonly top: number;
}

interface TranscriptState {
  readonly expanded: React.RefObject<Set<string>>;
  readonly restoreCursor: (page: ChatPage) => string | null;
  readonly rememberPage: (page?: ChatPage) => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly following: () => boolean;
  readonly reading: () => ReadingPosition | undefined;
  readonly remember: (next?: ReadingPosition) => void;
}

// Only changes to the follow setting need to render the Jump to latest button.
const createTranscriptState = (): TranscriptState => {
  const state: { reading?: ReadingPosition; oldest?: string } = {};
  const listeners = new Set<() => void>();
  const following = (): boolean => !state.reading;
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return (): void => { listeners.delete(listener); };
  };
  const remember = (next?: ReadingPosition): void => {
    const previous = following();
    state.reading = next;
    if (previous !== following()) { for (const notify of listeners) { notify(); } }
  };
  // A new turn can move the saved message beyond its previous page.
  const restoreCursor = (page: ChatPage): string | null => {
    if (state.reading && hasText(state.oldest) && !page.data.some(turn => turn.id === state.oldest)) { return page.nextCursor; }
    return "";
  };
  const rememberPage = (page?: ChatPage): void => {
    if (page && !page.data.some(turn => turn.id === state.oldest)) { state.oldest = page.data.at(0)?.id; }
  };
  return { expanded: { current: new Set() }, following, reading: () => state.reading, remember, rememberPage, restoreCursor, subscribe };
};

type Pane = Readonly<Pick<HTMLElement, "getBoundingClientRect" | "querySelectorAll" | "scrollTop" | "scrollHeight">>;
type Row = Readonly<Pick<HTMLElement, "getBoundingClientRect">> & { readonly dataset: Readonly<DOMStringMap> };

const step = 1;
const turnSelector = "[data-turn-id]";
const messageSelector = "[data-message-id]";

const captureReading = (pane: Pane): ReadingPosition => {
  const { top } = pane.getBoundingClientRect();
  const turns = [...pane.querySelectorAll<HTMLElement>(turnSelector)];
  const index = Math.max(0, turns.findIndex((row: Row) => row.getBoundingClientRect().bottom > top));
  const turn = turns.at(index);
  const message = turn && [...turn.querySelectorAll<HTMLElement>(messageSelector)].find((row: Row) => {
    const rect = row.getBoundingClientRect();
    return rect.height > 0 && rect.bottom > top;
  });
  return {
    message: message?.dataset.messageId,
    next: turns[index + step]?.dataset.turnId,
    offset: (message?.getBoundingClientRect().top ?? top) - top,
    previous: turns[index - step]?.dataset.turnId,
    top: pane.scrollTop,
    turn: turn?.dataset.turnId,
    turnOffset: (turn?.getBoundingClientRect().top ?? top) - top,
  };
};

const messageTop = (turn: Readonly<Pick<HTMLElement, "querySelectorAll" | "getBoundingClientRect">>, reading: ReadingPosition): number => {
  const message = [...turn.querySelectorAll<HTMLElement>(messageSelector)].find((row: Row) => row.dataset.messageId === reading.message);
  const rect = message?.getBoundingClientRect();
  if (rect && rect.height > 0) { return rect.top - reading.offset; }
  return turn.getBoundingClientRect().top - reading.turnOffset;
};

const nearbyTop = (turns: readonly Row[], origin: number, reading: ReadingPosition): number => {
  const neighbor = turns.find(row => row.dataset.turnId === reading.next) ??
    turns.find(row => row.dataset.turnId === reading.previous);
  if (neighbor) { return origin + neighbor.getBoundingClientRect().top; }
  return reading.top;
};

const readingTop = (pane: Pane, reading?: ReadingPosition): number => {
  if (!reading) { return pane.scrollHeight; }
  const turns = [...pane.querySelectorAll<HTMLElement>(turnSelector)];
  const turn = turns.find((row: Row) => row.dataset.turnId === reading.turn);
  const origin = pane.scrollTop - pane.getBoundingClientRect().top;
  if (turn) { return origin + messageTop(turn, reading); }
  return nearbyTop(turns, origin, reading);
};

export { type TranscriptState, captureReading, createTranscriptState, readingTop };
