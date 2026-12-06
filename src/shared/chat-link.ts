export function chatLinkUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^https?:\/\/[^/\\?#\s@]+(?:[/?#]|$)/iu.test(value)) return undefined;

  try {
    return new URL(value).href;
  } catch {
    return undefined;
  }
}
