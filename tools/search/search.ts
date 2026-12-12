export type SearchKind = "chat" | "draft" | "activity";

export interface SearchRecord {
  readonly deviceId?: string;
  readonly profileId?: string;
  readonly initiatorId?: string;
  readonly requesterId?: string;
  readonly kind: SearchKind;
  readonly id: string;
  readonly timestamp: number;
  readonly fields: readonly string[];
  readonly threadId?: string;
  readonly parentThreadId?: string;
  readonly turnId?: string;
  readonly itemId?: string;
  readonly draftName?: string;
  readonly path?: string;
}

export type SearchResult = Omit<SearchRecord, "fields"> & { readonly excerpt: string };

const excerptLength = 180;
const contextLength = 60;

const splitsSurrogate = (field: string, at: number): boolean =>
  /[\uD800-\uDBFF]/u.test(field.charAt(at - 1)) && /[\uDC00-\uDFFF]/u.test(field.charAt(at));

const excerptAt = (field: string, offset: number): string => {
  let start = Math.max(0, offset - contextLength);
  let end = Math.min(field.length, start + excerptLength);
  // Preserve character boundaries when clipping UTF-16 text.
  if (splitsSurrogate(field, start)) {
    start -= 1;
  }
  if (splitsSurrogate(field, end)) {
    end -= 1;
  }
  return `${start > 0 ? "…" : ""}${field.slice(start, end)}${end < field.length ? "…" : ""}`;
};

type ResultOrder = Pick<SearchRecord, "timestamp" | "id" | "kind">;

const compare = (first: ResultOrder, second: ResultOrder): number =>
  second.timestamp - first.timestamp ||
  (first.id < second.id ? -1 : Number(first.id > second.id)) ||
  (first.kind < second.kind ? -1 : Number(first.kind > second.kind));

export const collectMatches = (query: string, limit: number): {
  readonly offer: (record: SearchRecord) => void;
  readonly results: readonly SearchResult[];
} => {
  const pattern = new RegExp(RegExp.escape(query), "iu");
  const results: SearchResult[] = [];

  const offer = ({ fields, ...record }: SearchRecord): void => {
    const last = results.at(-1);
    if (results.length === limit && last && compare(record, last) >= 0) {
      return;
    }
    for (const field of fields) {
      const offset = field.search(pattern);
      if (offset < 0) {
        continue;
      }
      const result = { ...record, excerpt: excerptAt(field, offset) };
      let low = 0;
      let high = results.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (compare(result, results[middle]) < 0) {
          high = middle;
        } else {
          low = middle + 1;
        }
      }
      results.splice(low, 0, result);
      if (results.length > limit) {
        results.pop();
      }
      return;
    }
  };

  return { offer, results };
};

export const terminalText = (value: string): string =>
  value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (character) =>
    `\\u{${character.codePointAt(0)?.toString(16)}}`);
