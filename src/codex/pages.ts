import { hasText } from "#src/shared/text";

interface Page<Item> {
  readonly data: readonly Item[];
  readonly nextCursor: string | null;
}

const pages = async function* pages<Item>(
  list: (cursor?: string) => Promise<Page<Item>>,
  catalog: string,
): AsyncGenerator<readonly Item[]> {
  const visited = new Set<string>();
  let page = await list();
  for (;;) {
    yield page.data;
    if (!hasText(page.nextCursor)) {
      return;
    }
    if (visited.has(page.nextCursor)) {
      throw new Error(`Codex repeated a ${catalog} cursor.`);
    }
    visited.add(page.nextCursor);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each page supplies the cursor for the next request.
    page = await list(page.nextCursor);
  }
};

export { pages };
