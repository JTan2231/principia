const byteCount = 16;
const hexRadix = 16;
const hexDigitsPerByte = 2;
const versionMask = 0x0F;
const version = 0x40;
const variantMask = 0x3F;
const variant = 0x80;
const firstGroup = 8;
const secondGroup = 12;
const thirdGroup = 16;
const fourthGroup = 20;

// WebKit can omit randomUUID when the editor uses a custom scheme.
const newUUID = (): string => {
  if (typeof crypto.randomUUID === "function") { return crypto.randomUUID(); }
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  // oxlint-disable-next-line eslint/no-bitwise -- Set the UUID version bits.
  bytes[6] = (bytes[6] & versionMask) | version;
  // oxlint-disable-next-line eslint/no-bitwise -- Set the UUID variant bits.
  bytes[8] = (bytes[8] & variantMask) | variant;
  const hex = Array.from(bytes, byte => byte.toString(hexRadix).padStart(hexDigitsPerByte, "0")).join("");
  return [
    hex.slice(0, firstGroup), hex.slice(firstGroup, secondGroup), hex.slice(secondGroup, thirdGroup),
    hex.slice(thirdGroup, fourthGroup), hex.slice(fourthGroup),
  ].join("-");
};

export { newUUID };
