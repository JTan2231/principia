const chatLinkUrl = (value: unknown): string => {
  if (typeof value !== "string" || !/^https?:\/\/[^/\\?#\s@]+(?:[/?#]|$)/iu.test(value) || !URL.canParse(value)) {
    return "";
  }
  return new URL(value).href;
};

export { chatLinkUrl };
