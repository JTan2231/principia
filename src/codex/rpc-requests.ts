import { CodexConnectionError } from "./connection-error";
import { CodexRpcError } from "./rpc-error";
import type { RequestId } from "./generated/RequestId";

type JsonObject = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Readonly<Error>) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

const MAX_PENDING_REQUESTS = 128;
const REQUEST_TIMEOUT_MS = 30_000;

const rejectReply = (pending: Readonly<Pick<Pending, "reject">>, error: unknown): boolean => {
  if (isObject(error) && typeof error.code === "number" && typeof error.message === "string") {
    pending.reject(new CodexRpcError(error.code, error.message));
    return true;
  }
  pending.reject(new CodexConnectionError("Codex returned an invalid error response."));
  return false;
};

const writeError = (error: unknown): Error => {
  if (error instanceof Error) {
    return error;
  }
  return new CodexConnectionError("Could not write to Codex.");
};

type RequestSignal = Readonly<Pick<AbortSignal, "aborted" | "addEventListener" | "removeEventListener" | "throwIfAborted">>;

class RpcRequests {
  private readonly pending = new Map<RequestId, Pending>();

  public async start(id: RequestId, send: () => void, onTimeout: () => void): Promise<unknown> {
    if (this.pending.size >= MAX_PENDING_REQUESTS) {
      throw new Error("Too many pending Codex requests.");
    }
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const timer = setTimeout(onTimeout, REQUEST_TIMEOUT_MS);
    this.pending.set(id, { reject, resolve, timer });
    try {
      send();
    } catch (error) {
      this.take(id);
      throw writeError(error);
    }
    return promise;
  }

  public async startCancelable(id: RequestId, send: () => void, signal: RequestSignal): Promise<unknown> {
    signal.throwIfAborted();
    const abort = (): void => { this.reject(id, new Error("Codex request canceled.")); };
    signal.addEventListener("abort", abort, { once: true });
    try {
      return await this.start(id, send, abort);
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }

  public receive(id: RequestId, message: JsonObject): boolean {
    const hasResult = Object.hasOwn(message, "result");
    if (hasResult === Object.hasOwn(message, "error")) {
      return false;
    }
    const pending = this.take(id);
    if (!pending) {
      return true;
    }
    if (hasResult) {
      pending.resolve(message.result);
      return true;
    }
    return rejectReply(pending, message.error);
  }

  private take(id: RequestId): Pending | undefined {
    const pending = this.pending.get(id);
    if (pending) {
      clearTimeout(pending.timer);
      this.pending.delete(id);
    }
    return pending;
  }

  public reject(id: RequestId, error: Readonly<Error>): void {
    this.take(id)?.reject(error);
  }

  public disconnect(error: Readonly<Error>): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}

export { type JsonObject, type RequestSignal, RpcRequests, isObject };
