import { dlopen, read } from "bun:ffi";
import { mkdir, open } from "node:fs/promises";
import { constants } from "node:os";
import pathTools from "node:path";

// Rust File::lock uses flock on the store's .lock descriptor.
// Poll a nonblocking lock so concurrent saves can finish on this event loop.
const shared = 1;
const exclusive = 2;
const nonblocking = 4;
const retryMilliseconds = 10;
const flock = { args: ["i32", "i32"], returns: "i32" } as const;
const errno = { args: [], returns: "ptr" } as const;
interface System {
  readonly lock: (fd: number, mode: number) => number;
  readonly error: () => number;
}
const system = (): System => {
  let path = "libc.so.6";
  let symbol = "__errno_location";
  if (process.platform === "darwin") {
    path = "/usr/lib/libSystem.B.dylib";
    symbol = "__error";
  }
  const library = dlopen(path, { flock, [symbol]: errno });
  const error = (): number => {
    const pointer = library.symbols[symbol]();
    if (pointer === null) { throw new Error("Cannot read the lock error."); }
    return read.i32(pointer);
  };
  return { error, lock: library.symbols.flock };
};
const runtime: { api?: System } = {};
const acquire = async (descriptor: number, write: boolean): Promise<void> => {
  runtime.api ??= system();
  const { error, lock } = runtime.api;
  let mode = shared;
  if (write) { mode = exclusive; }
  while (lock(descriptor, mode + nonblocking) !== 0) {
    const code = error();
    if (code !== constants.errno.EAGAIN && code !== constants.errno.EINTR) {
      throw new Error(`Cannot lock the Ashtray store (errno ${code}).`);
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- Wait for the lock holder to close its descriptor.
    await Bun.sleep(retryMilliseconds);
  }
};
const hasCode = (error: unknown, code: string): boolean =>
  error instanceof Error && "code" in error && error.code === code;
const privateFile = 0o600;
const openLock = async (directory: string, write: boolean): Promise<Awaited<ReturnType<typeof open>> | false> => {
  const path = pathTools.join(directory, ".lock");
  if (write) {
    await mkdir(directory, { mode: 0o700, recursive: true });
    return open(path, "a+", privateFile);
  }
  try {
    return await open(path, "r");
  } catch (error) {
    if (hasCode(error, "ENOENT")) { return false; }
    throw error;
  }
};
const locked = async <Result>(directory: string, write: boolean, operation: () => Promise<Result>): Promise<Result> => {
  const file = await openLock(directory, write);
  if (file === false) { return operation(); }
  try {
    await acquire(file.fd, write);
    return await operation();
  } finally {
    await file.close();
  }
};
export { hasCode, locked };
