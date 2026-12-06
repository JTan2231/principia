import { initialRevision } from "./revision";
import { hasText } from "#src/shared/text";
import { useCallback, useEffect, useRef, useState } from "react";

const messageFor = (error: unknown) : string => {
  if (error instanceof Error && error.message) { return error.message; }
return "An unexpected error occurred.";
};

interface Feed<Result> { readonly key: string | null; readonly pages: readonly Result[]; readonly busy: boolean; readonly error: string | null }

interface FeedView<Result> {
  readonly pages: readonly Result[];
  readonly busy: boolean;
  readonly error: string | null;
  readonly load: (cursor?: string) => Promise<void>;
}

const useFeed = <Result>(key: string | null, ready: boolean, revision: number, read: (cursor?: string) => Promise<Result>): FeedView<Result> => {
  const serial = useRef(initialRevision);
const [feed, setFeed] = useState<Feed<Result>>({ busy: false, error: null, key: null, pages: [] });
const load = useCallback(async (cursor?: string) => {
    if (key === null || !ready) {return;}
    serial.current += 1;
    const request = serial.current;
    setFeed(previous => ({
      busy: true, error: null, key, pages: previous.key === key ? previous.pages : [],
    }));
    try {
      const page = await read(cursor);
      if (request !== serial.current) {return;}
      setFeed(previous => ({
        busy: false, error: null, key, pages: hasText(cursor) ? [...previous.pages, page] : [page],
      }));
    } catch (error) {
      if (request !== serial.current) {return;}
      const message = messageFor(error);
      setFeed(previous => ({ ...previous, busy: false, error: message }));
    }
  }, [key, ready, read]);
const invalidate = useCallback(() => {
    serial.current += 1;
  }, []);

  useEffect(() => {
    void load();
    return invalidate;
  }, [invalidate, load, revision]);

  const current = feed.key === key ? feed : { busy: key !== null, error: null, pages: [] };
  return { ...current, busy: ready && current.busy, load };
};

export { messageFor, useFeed };
