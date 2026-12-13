import { useCallback, useEffect, useRef, useState } from "react";
import { hasText } from "#src/shared/text";
import { nextRevision } from "./revision";

const messageFor = (error: unknown): string => {
  if (error instanceof Error && error.message !== "") { return error.message; }
  return "An unexpected error occurred.";
};

interface Feed<Result> {
  readonly busy: boolean;
  readonly error?: string;
  readonly key?: string;
  readonly pages: readonly Result[];
  readonly revision?: number;
}
interface FeedView<Result> {
  readonly busy: boolean;
  readonly error?: string;
  readonly load: (cursor?: string) => Promise<void>;
  readonly pages: readonly Result[];
}
interface FeedQuery<Result> {
  readonly key?: string;
  readonly ready: boolean;
  readonly revision: number;
  readonly read: (cursor?: string) => Promise<Result>;
  readonly pageCursor?: (page: Result, loaded: number, previous: number) => string | null;
}
interface ReadRange {
  readonly cursor?: string;
  readonly count: number;
  readonly current: () => boolean;
}

const readPages = async <Result>({ read, pageCursor }: Pick<FeedQuery<Result>, "read" | "pageCursor">, range: ReadRange): Promise<Result[]> => {
  const pages: Result[] = [];
  const seen = new Set<string>();
  let { cursor } = range;
  do {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each response supplies the next cursor.
    const page = await read(cursor);
    pages.push(page);
    seen.add(cursor ?? "");
    cursor = pageCursor?.(page, pages.length, range.count) ?? "";
    // A manual request adds one page. Refreshes can span several pages.
  } while (!hasText(range.cursor) && hasText(cursor) && !seen.has(cursor) && range.current());
  return pages;
};

const priorPages = <Result>(previous: Feed<Result>, key?: string): readonly Result[] => {
  if (key === previous.key) { return previous.pages; }
  return [];
};

interface LoadedRange { readonly count: number; readonly key: string; }
const loadedCount = (range: LoadedRange, key: string): number => {
  if (range.key === key) { return range.count; }
  return 0;
};
const tryLoad = async <Result>(query: Pick<FeedQuery<Result>, "read" | "pageCursor">, range: ReadRange, callbacks: {
  readonly succeed: (pages: readonly Result[]) => void;
  readonly fail: (message: string) => void;
}): Promise<void> => {
  try { callbacks.succeed(await readPages(query, range)); }
  catch (error) { if (range.current()) { callbacks.fail(messageFor(error)); } }
};

const useFeed = <Result>({ key, ready, revision, read, pageCursor }: FeedQuery<Result>): FeedView<Result> => {
  const serial = useRef(0);
  const loaded = useRef<LoadedRange>({ count: 0, key: "" });
  const [feed, setFeed] = useState<Feed<Result>>({ busy: false, pages: [] });
  const load = useCallback(async (cursor?: string): Promise<void> => {
    if (!hasText(key) || !ready) { return; }
    const request = nextRevision(serial.current);
    serial.current = request;
    const current = (): boolean => request === serial.current;
    setFeed(previous => ({ busy: true, key, pages: priorPages(previous, key), revision }));
    const succeed = (pages: readonly Result[]): void => {
      if (!current()) { return; }
      let count = pages.length;
      if (hasText(cursor) && loaded.current.key === key) { count += loaded.current.count; }
      loaded.current = { count, key };
      setFeed(previous => {
        if (hasText(cursor)) { return { busy: false, key, pages: [...priorPages(previous, key), ...pages], revision }; }
        return { busy: false, key, pages, revision };
      });
    };
    const fail = (error: string): void => {
      setFeed(previous => ({ busy: false, error, key, pages: priorPages(previous, key), revision }));
    };
    await tryLoad({ pageCursor, read }, { count: loadedCount(loaded.current, key), current, cursor }, { fail, succeed });
  }, [key, pageCursor, read, ready, revision]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) { void load(); } });
    return (): void => {
      active = false;
      serial.current = nextRevision(serial.current);
    };
  }, [load]);
  if (feed.key !== key || !hasText(key)) { return { busy: ready && hasText(key), load, pages: [] }; }
  if (feed.revision !== revision) { return { busy: ready, load, pages: feed.pages }; }
  return { ...feed, busy: ready && feed.busy, load };
};

export { messageFor, useFeed };
