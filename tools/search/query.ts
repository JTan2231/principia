import { withOrigins } from "./origins";
import { searchCodex } from "./codex";
import { searchDrafts } from "./drafts";
import { collectMatches, type SearchKind, type SearchResult } from "./search";

export const kinds: readonly SearchKind[] = ["chat", "draft", "activity"];
export const defaultLimit = 20;

export const searchProfile = async (
  profile: string,
  phrase: string,
  kind: SearchKind | undefined,
  limit: number,
): Promise<readonly SearchResult[]> => {
  const selected = new Set(kind ? [kind] : kinds);
  const { offer, results } = collectMatches(phrase, limit);
  if (selected.has("chat") || selected.has("activity")) {
    await searchCodex(profile, selected, offer);
  }
  if (selected.has("draft")) {
    await searchDrafts(profile, offer);
  }
  return withOrigins(profile, results);
};
