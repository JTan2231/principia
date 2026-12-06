import { useCallback, useEffect, useRef, useState } from "react";

export function messageFor(error: unknown) {
  return error instanceof Error && error.message ? error.message : "An unexpected error occurred.";
}

type Feed<Result> = { key: string | null; pages: Result[]; busy: boolean; error: string | null };

export function useFeed<Result>(
  key: string | null,
  ready: boolean,
  revision: number,
  read: (cursor?: string) => Promise<Result>,
  pageCursor?: (page: Result) => string | null,
) {
  const serial = useRef(0);
  const loaded = useRef<{ key: string | null; count: number }>({ key: null, count: 0 });
  const [feed, setFeed] = useState<Feed<Result>>({ key: null, pages: [], busy: false, error: null });

  const load = useCallback(async (cursor?: string) => {
    if (key === null || !ready) return;
    serial.current += 1;
    const request = serial.current;
    setFeed(previous => ({
      key, pages: previous.key === key ? previous.pages : [], busy: true, error: null,
    }));
    try {
      const page = await read(cursor);
      const pages = [page];
      const loadedCount = loaded.current.key === key ? loaded.current.count : 0;
      if (pageCursor && !cursor) {
        let nextCursor = pageCursor(page);
        while (nextCursor && pages.length < loadedCount && request === serial.current) {
          // oxlint-disable-next-line eslint/no-await-in-loop -- Each page supplies the cursor for the next page.
          const nextPage = await read(nextCursor);
          pages.push(nextPage);
          nextCursor = pageCursor(nextPage);
        }
      }
      if (request !== serial.current) return;
      loaded.current = { key, count: (cursor ? loadedCount : 0) + pages.length };
      setFeed(previous => ({
        key, pages: cursor ? [...previous.pages, ...pages] : pages, busy: false, error: null,
      }));
    } catch (error) {
      if (request !== serial.current) return;
      const message = messageFor(error);
      setFeed(previous => ({ ...previous, busy: false, error: message }));
    }
  }, [key, pageCursor, ready, read]);

  const invalidate = useCallback(() => {
    serial.current += 1;
  }, []);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- The feed marks a new bridge request as busy before awaiting it.
    void load();
    return invalidate;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- History notifications invalidate the current feed.
  }, [invalidate, load, revision]);

  const current = feed.key === key ? feed : { pages: [], busy: key !== null, error: null };
  return { ...current, busy: ready && current.busy, load };
}
