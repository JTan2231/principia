import type { DeepReadonly } from "#src/shared/readonly";
import type { VideoSource } from "./video-content";

interface UploadedFile {
  readonly accountId: string;
  readonly fileId: string;
  readonly fileName: string;
}

type Signal = Readonly<AbortSignal>;
interface Upload {
  readonly write: (offset: number, bytes: DeepReadonly<Buffer>, signal: Signal) => Promise<void>;
  readonly complete: (signal: Signal) => Promise<UploadedFile>;
  readonly cancel: () => Promise<void>;
}

interface CloudDestination {
  readonly accountId: string;
  readonly signal: Signal;
  readonly uploads?: {
    readonly currentAccount: () => string | undefined;
    readonly begin: (accountId: string, file: VideoSource, signal: Signal) => Promise<Upload>;
  };
}

const authenticated = ({ accountId, signal, uploads }: CloudDestination): NonNullable<CloudDestination["uploads"]> => {
  signal.throwIfAborted();
  if (!uploads || !accountId || uploads.currentAccount() !== accountId) {
    throw new Error("File uploads are unavailable for this account.");
  }
  return uploads;
};

type ReadChunk = (offset: number) => Promise<Buffer>;
const transfer = async (
  destination: CloudDestination, upload: Upload, { read, size }: Readonly<{ read: ReadChunk; size: number }>,
): Promise<void> => {
  let offset = 0;
  while (offset < size) {
    authenticated(destination);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Read one verified chunk at a time.
    const bytes = await read(offset);
    if (bytes.length === 0 || offset + bytes.length > size) { throw new Error("The video changed. Attach it again."); }
    authenticated(destination);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Wait for acknowledgement before advancing the offset.
    await upload.write(offset, bytes, destination.signal);
    offset += bytes.length;
  }
};

const confirm = async (destination: CloudDestination, upload: Upload, name: string): Promise<UploadedFile> => {
  authenticated(destination);
  const file = await upload.complete(destination.signal);
  authenticated(destination);
  if (file.accountId !== destination.accountId || !file.fileId.trim() || file.fileName !== name) {
    throw new Error("Could not confirm the uploaded video. Retry the upload.");
  }
  return file;
};

// A retry opens a new transfer from byte zero. Never pass the source path to the destination.
const uploadVideo = async (
  destination: CloudDestination, { name, mime, size }: VideoSource, read: ReadChunk,
): Promise<UploadedFile> => {
  const { accountId, signal } = destination;
  const upload = await authenticated(destination).begin(accountId, { mime, name, size }, signal);
  try {
    await transfer(destination, upload, { read, size });
    return await confirm(destination, upload, name);
  } catch (error) {
    await Promise.allSettled([upload.cancel()]);
    throw error;
  }
};

export { type CloudDestination, type UploadedFile, uploadVideo };
