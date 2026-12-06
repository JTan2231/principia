export function chatLinkUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^https?:\/\/[^/\\?#\s@]+(?:[/?#]|$)/i.test(value)) return;

  try {
    return new URL(value).href;
  } catch {
    return undefined;
  }
}
