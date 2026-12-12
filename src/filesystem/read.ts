import type { FileHandle } from "node:fs/promises";
import type { Stats } from "node:fs";
import { constants } from "node:fs";
import { open } from "node:fs/promises";

type RegularFile = Readonly<Pick<FileHandle, "read" | "readFile" | "createReadStream">>;
type FileDetails = Readonly<Pick<Stats, "dev" | "ino" | "size" | "mode" | "mtimeMs">>;

// Reject a replaced final link and avoid blocking when a device or pipe replaces the file.
// oxlint-disable-next-line eslint/no-bitwise -- Combine the POSIX open flags.
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const withRegularFile = async <Value>(
  path: string,
  task: (file: RegularFile, entry: FileDetails) => Promise<Value>,
  message = `Expected a regular file at ${path}.`,
): Promise<Value> => {
  const file = await open(path, readFlags).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ELOOP") {
      throw new Error(message, { cause: error });
    }
    throw error;
  });
  try {
    const entry = await file.stat();
    if (!entry.isFile()) { throw new Error(message); }
    return await task(file, entry);
  } finally {
    await file.close();
  }
};

interface ReadOptions {
  readonly maxBytes?: number;
  readonly message?: string;
  readonly verify?: (entry: FileDetails) => Promise<void>;
}

// Read only the inspected extent, even if the file grows during the read.
const readExtent = async (file: RegularFile, size: number): Promise<Buffer> => {
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- A regular-file read can return a partial buffer.
    const { bytesRead } = await file.read(bytes, offset, size - offset, offset);
    if (bytesRead === 0) { throw new Error("The file changed while it was open."); }
    offset += bytesRead;
  }
  return bytes;
};

const readRegular = async (path: string, { maxBytes, message, verify }: ReadOptions = {}): Promise<Buffer> =>
  withRegularFile(path, async (file, entry) => {
    if (typeof maxBytes === "number" && entry.size > maxBytes) {
      throw new Error(message ?? `The file exceeds ${maxBytes} bytes.`);
    }
    await verify?.(entry);
    if (typeof maxBytes === "number") { return readExtent(file, entry.size); }
    return file.readFile();
  }, message);

export { readRegular, withRegularFile, type RegularFile };
