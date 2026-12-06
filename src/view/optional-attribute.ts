const optionalAttribute = <Value extends number | string>(include: boolean, value: Value): Value | undefined => {
  if (include) {
    return value;
  }
  // oxlint-disable-next-line eslint/no-undefined -- React omits the HTML attribute when its value is undefined.
  return undefined;
};

export { optionalAttribute };
