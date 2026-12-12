const digits = (value: number): string => {
  const tenths = 10;
  return String(Math.round(value * tenths) / tenths);
};

export { digits };
