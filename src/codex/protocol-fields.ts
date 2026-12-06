// The desktop RPC uses null for fields that older Codex responses can omit.
const nullable = <Value = never>(value?: Value | null): Value | null =>
  // oxlint-disable-next-line unicorn/no-null -- The desktop response must serialize an empty field.
  value ?? null;

const optional = <Value = never>(value?: Value | null): Value | undefined => {
  if (value === null) {
    // oxlint-disable-next-line eslint/no-undefined -- Codex treats an omitted request field differently from JSON null.
    return undefined;
  }
  return value;
};

export { nullable, optional };
