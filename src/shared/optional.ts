const isDefined = <Value>(value: Value | undefined): value is Value =>
  // oxlint-disable-next-line eslint/no-undefined -- JSON null and an absent field have distinct wire meanings.
  value !== undefined;

export { isDefined };
