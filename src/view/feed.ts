import { useCallback, useEffect, useRef, useState } from "react";

export function messageFor(error: unknown) {
  return error instanceof Error && error.message ? error.message : "An unexpected error occurred.";
}

type Feed<Result> = { key: string | null; pages: Result[]; busy: boolean; error: string | null };

export function useFeed<Result>(key: string | null, ready: boolean, revision: number, read: (cursor?: string) => Promise<Result>) {
  const serial = useRef(0);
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
      if (request !== serial.current) return;
      setFeed(previous => ({
        key, pages: cursor ? [...previous.pages, page] : [page], busy: false, error: null,
      }));
    } catch (error) {
      if (request !== serial.current) return;
      const message = messageFor(error);
      setFeed(previous => ({ ...previous, busy: false, error: message }));
    }
  }, [key, ready, read]);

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
