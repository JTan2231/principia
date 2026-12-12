import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { hostname, homedir } from "node:os";
import path from "node:path";
import { readPrivateJson, writePrivateJsonOnce, isMissingFile } from "#src/main/private-json";
import { protocol, type Identity } from "./types";

export async function readOr<T>(file: string, fallback: T): Promise<T> {
  try {
    return (await readPrivateJson(file)) as T;
  } catch (error) {
    if (isMissingFile(error)) return fallback;
    throw error;
  }
}

export const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[\w-]{43}$/u.test(id) && Buffer.from(id, "base64url").toString("base64url") === id;
export const validProfile = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9-]{36}$/u.test(id);

export async function credentials(profile: string, host: boolean) {
  const directory = path.join(homedir(), ".principia", "devices");
  const file = path.join(directory, "identity.json");
  if (!(await readOr(file, false))) {
    const pair = generateKeyPairSync("ed25519");
    await writePrivateJsonOnce(file, {
      key: pair.privateKey.export({ type: "pkcs8", format: "pem" }),
      name: hostname(),
    });
  }
  const record = (await readPrivateJson(file)) as { key: string; name: string };
  const privateKey = createPrivateKey(record.key);
  const id = createPublicKey(privateKey).export({ format: "jwk" }).x;
  if (privateKey.asymmetricKeyType !== "ed25519" || !validId(id) || !validProfile(profile))
    throw new Error("Invalid device key.");
  const local: Identity = {
    id,
    profile,
    version: protocol,
    os: process.platform,
    name: record.name,
    capabilities: host ? ["client", "chat", "drafts", "activity"] : ["client"],
  };
  return {
    file,
    record,
    local,
    signature: (data: string) => sign(null, Buffer.from(data), privateKey).toString("base64url"),
  };
}
export type Credentials = Awaited<ReturnType<typeof credentials>>;
export function validSignature(id: string, data: string, signature: string) {
  if (!validId(id) || typeof signature !== "string") return false;
  const key = createPublicKey({ format: "jwk", key: { kty: "OKP", crv: "Ed25519", x: id } });
  return verify(null, Buffer.from(data), key, Buffer.from(signature, "base64url"));
}
