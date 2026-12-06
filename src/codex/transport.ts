import type { DeepReadonly } from "#src/shared/readonly";
import type { CancelLoginAccountParams } from "./generated/v2/CancelLoginAccountParams";
import type { CancelLoginAccountResponse } from "./generated/v2/CancelLoginAccountResponse";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { CodexConnectionError } from "./connection-error";
import { CodexRpcError } from "./rpc-error";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { GetAccountParams } from "./generated/v2/GetAccountParams";
import type { GetAccountResponse } from "./generated/v2/GetAccountResponse";
import type { InitializeParams } from "./generated/InitializeParams";
import type { InitializeResponse } from "./generated/InitializeResponse";
import type { LoginAccountParams } from "./generated/v2/LoginAccountParams";
import type { LoginAccountResponse } from "./generated/v2/LoginAccountResponse";
import type { LogoutAccountResponse } from "./generated/v2/LogoutAccountResponse";
import type { ProjectCreateParams } from "./generated/v2/ProjectCreateParams";
import type { ProjectCreateResponse } from "./generated/v2/ProjectCreateResponse";
import type { ProjectListParams } from "./generated/v2/ProjectListParams";
import type { ProjectListResponse } from "./generated/v2/ProjectListResponse";
import type { ProjectReadParams } from "./generated/v2/ProjectReadParams";
import type { ProjectReadResponse } from "./generated/v2/ProjectReadResponse";
import type { RequestId } from "./generated/RequestId";
import type { ThreadArchiveParams } from "./generated/v2/ThreadArchiveParams";
import type { ThreadArchiveResponse } from "./generated/v2/ThreadArchiveResponse";
import type { ThreadDeleteParams } from "./generated/v2/ThreadDeleteParams";
import type { ThreadDeleteResponse } from "./generated/v2/ThreadDeleteResponse";
import type { ThreadForkParams } from "./generated/v2/ThreadForkParams";
import type { ThreadForkResponse } from "./generated/v2/ThreadForkResponse";
import type { ThreadListParams } from "./generated/v2/ThreadListParams";
import type { ThreadListResponse } from "./generated/v2/ThreadListResponse";
import type { ThreadReadParams } from "./generated/v2/ThreadReadParams";
import type { ThreadReadResponse } from "./generated/v2/ThreadReadResponse";
import type { ThreadResumeParams } from "./generated/v2/ThreadResumeParams";
import type { ThreadResumeResponse } from "./generated/v2/ThreadResumeResponse";
import type { ThreadRevertParams } from "./generated/v2/ThreadRevertParams";
import type { ThreadRevertResponse } from "./generated/v2/ThreadRevertResponse";
import type { ThreadSetNameParams } from "./generated/v2/ThreadSetNameParams";
import type { ThreadSetNameResponse } from "./generated/v2/ThreadSetNameResponse";
import type { ThreadStartParams } from "./generated/v2/ThreadStartParams";
import type { ThreadStartResponse } from "./generated/v2/ThreadStartResponse";
import type { ThreadTurnsListParams } from "./generated/v2/ThreadTurnsListParams";
import type { ThreadTurnsListResponse } from "./generated/v2/ThreadTurnsListResponse";
import type { ThreadUnarchiveParams } from "./generated/v2/ThreadUnarchiveParams";
import type { ThreadUnarchiveResponse } from "./generated/v2/ThreadUnarchiveResponse";
import type { ThreadUnsubscribeParams } from "./generated/v2/ThreadUnsubscribeParams";
import type { ThreadUnsubscribeResponse } from "./generated/v2/ThreadUnsubscribeResponse";
import type { TurnInterruptParams } from "./generated/v2/TurnInterruptParams";
import type { TurnInterruptResponse } from "./generated/v2/TurnInterruptResponse";
import type { TurnStartParams } from "./generated/v2/TurnStartParams";
import type { TurnStartResponse } from "./generated/v2/TurnStartResponse";
import { isDefined } from "#src/shared/optional";
import { spawn } from "node:child_process";

interface Methods {
  initialize: [InitializeParams, InitializeResponse];
  "account/read": [GetAccountParams, GetAccountResponse];
  "account/login/start": [Extract<LoginAccountParams, { type: "chatgpt" }>, LoginAccountResponse];
  "account/login/cancel": [CancelLoginAccountParams, CancelLoginAccountResponse];
  "account/logout": [undefined, LogoutAccountResponse];
  "model/list": [
    { cursor?: string; limit: number; includeHidden: boolean },
    {
      data: {
        model: string;
        displayName: string;
        isDefault: boolean;
        defaultReasoningEffort: string;
        supportedReasoningEfforts?: { reasoningEffort: string }[];
      }[];
      nextCursor: string | null;
    },
  ];
  "project/list": [ProjectListParams, ProjectListResponse];
  "project/read": [ProjectReadParams, ProjectReadResponse];
  "project/create": [ProjectCreateParams, ProjectCreateResponse];
  "thread/list": [ThreadListParams, ThreadListResponse];
  "thread/read": [ThreadReadParams, ThreadReadResponse];
  "thread/start": [ThreadStartParams & { projectId?: string | null }, ThreadStartResponse];
  "thread/resume": [ThreadResumeParams, ThreadResumeResponse];
  "thread/turns/list": [ThreadTurnsListParams, ThreadTurnsListResponse];
  "thread/name/set": [ThreadSetNameParams, ThreadSetNameResponse];
  "thread/archive": [ThreadArchiveParams, ThreadArchiveResponse];
  "thread/unarchive": [ThreadUnarchiveParams, ThreadUnarchiveResponse];
  "thread/unsubscribe": [ThreadUnsubscribeParams, ThreadUnsubscribeResponse];
  "thread/delete": [ThreadDeleteParams, ThreadDeleteResponse];
  "thread/fork": [ThreadForkParams, ThreadForkResponse];
  "thread/revert": [ThreadRevertParams, ThreadRevertResponse];
  "turn/start": [TurnStartParams & { collaborationMode?: CollaborationMode }, TurnStartResponse];
  "turn/interrupt": [TurnInterruptParams, TurnInterruptResponse];
}

interface ChildOptions {
  readonly binary: string;
  readonly codexHome: string;
  readonly cwd: string;
}
type JsonObject = Readonly<Record<string, unknown>>;
interface RpcError {
  readonly code: number;
  readonly message: string;
}
interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Readonly<Error>) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}
interface Connection {
  child: ChildProcessWithoutNullStreams;
  buffer: string;
  ready: Promise<void>;
  pending: Map<RequestId, Pending>;
}

type IncomingMessage =
  | { readonly type: "notification"; readonly method: string; readonly params: unknown }
  | {
      readonly type: "request";
      readonly id: RequestId;
      readonly method: string;
      readonly params: unknown;
      readonly respond: (response: { readonly result: unknown } | { readonly error: RpcError }) => void;
    };

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_FRAME_LENGTH = 33_554_432;
const CHILD_SHUTDOWN_MS = 1000;
const MAX_PENDING_REQUESTS = 128;

const isObject = (value: unknown): value is JsonObject => 
  typeof value === "object" && value !== null && !Array.isArray(value)
;

class CodexTransport {
  private readonly options: ChildOptions;
  private readonly onMessage: (message: IncomingMessage) => void;
  private readonly onDisconnect: (error: Readonly<CodexConnectionError>) => void;

  private connection: Connection | null = null;
  private nextRequestId = 0;
  private closed = false;

  public constructor(
    options: DeepReadonly<ChildOptions>,
    onMessage: (message: IncomingMessage) => void,
    onDisconnect: (error: Readonly<CodexConnectionError>) => void,
  ) {
    this.options = options;
    this.onMessage = onMessage;
    this.onDisconnect = onDisconnect;
  }

  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the same pending operation.
  public connect(): Promise<void> {
    if (this.closed) {
      return Promise.reject(new CodexConnectionError("Codex is closed."));
    }
    if (this.connection) {
      return this.connection.ready;
    }

    const env: Record<string, string> = { CODEX_HOME: this.options.codexHome };
    for (const name of ["HOME", "USER", "LOGNAME", "PATH", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"]) {
      const value = Bun.env[name];
      if (isDefined(value)) {
        env[name] = value;
      }
    }
    const child = spawn(this.options.binary, ["app-server", "--listen", "stdio://"], {
      cwd: this.options.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const connection: Connection = {
      buffer: "",
      child,
      pending: new Map(),
      ready: Promise.resolve(),
    };
    this.connection = connection;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      this.read(connection, chunk);
    });
    child.stderr.resume();
    child.stdout.on("error", () => {
      this.disconnect(connection, "Could not read from Codex.");
    });
    child.stdin.on("error", () => {
      this.disconnect(connection, "Could not write to Codex.");
    });
    child.on("error", () => {
      this.disconnect(connection, "Could not start the pinned Codex binary.");
    });
    child.on("close", () => {
      this.disconnect(connection, "The Codex process exited.");
    });

    connection.ready = this.initialize(connection);
    return connection.ready;
  }

  private async initialize(connection: Connection): Promise<void> {
    try {
      const response = await this.sendRequest(connection, "initialize", {
        capabilities: { experimentalApi: true, requestAttestation: false },
        clientInfo: { name: "principia", title: "Principia", version: "0.1.0" },
      });
      if (!isObject(response) || typeof response.codexHome !== "string") {
        throw new CodexConnectionError("Codex returned an invalid initialization response.");
      }
      this.write(connection, { method: "initialized" });
    } catch (error) {
      this.disconnect(connection, "Could not initialize Codex.");
      throw error;
    }
  }

  public async request<Method extends Exclude<keyof Methods, "initialize">>(
    method: Method,
    ...[params]: [Methods[Method][0]] extends [undefined] ? [] : [Methods[Method][0]]
  ): Promise<Methods[Method][1]> {
    const { connection } = this;
    if (!connection) {
      throw new CodexConnectionError("Codex is offline.");
    }
    await connection.ready;
    return this.sendRequest(connection, method, params);
  }

  public async close(): Promise<void> {
    this.closed = true;
    const { connection } = this;
    if (!connection) {
      return;
    }
    this.disconnect(connection, "Codex closed.", false);
    const { child } = connection;
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }

    const { promise, resolve } = Promise.withResolvers<void>();
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, CHILD_SHUTDOWN_MS);
      child.once("close", () => {
        clearTimeout(timer);
        resolve();
      });
    await promise;
  }

  private async sendRequest<Method extends keyof Methods>(
    connection: Connection,
    method: Method,
    params: Methods[Method][0],
  ): Promise<Methods[Method][1]> {
    if (connection.pending.size >= MAX_PENDING_REQUESTS) {
      throw new Error("Too many pending Codex requests.");
    }
    this.nextRequestId += 1;
    const id = `principia-${this.nextRequestId}`;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
      const timer = setTimeout(() => {
        this.disconnect(connection, `Codex did not answer ${method}.`);
      }, REQUEST_TIMEOUT_MS);
      connection.pending.set(id, { reject, resolve, timer });
      try {
        this.write(connection, { id, method, params });
      } catch (error) {
        clearTimeout(timer);
        connection.pending.delete(id);
        reject(error instanceof Error ? error : new CodexConnectionError("Could not write to Codex."));
      }
    const result = await promise;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The response ID selects the request and its pinned method contract.
    return result as Methods[Method][1];
  }

  private write(connection: Connection, message: JsonObject): void {
    if (this.connection !== connection || connection.child.stdin.destroyed) {
      throw new CodexConnectionError("Codex disconnected before the request could be sent.");
    }
    connection.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private read(connection: Connection, chunk: string): void {
    if (this.connection !== connection) {
      return;
    }
    const lines = (connection.buffer + chunk).split("\n");
    connection.buffer = lines.pop() ?? "";
    if (connection.buffer.length > MAX_FRAME_LENGTH) {
      this.disconnect(connection, "Codex exceeded the protocol frame size limit.");
      return;
    }
    for (const line of lines) {
      if (this.connection !== connection) {
        return;
      }
      if (line.length > MAX_FRAME_LENGTH) {
        this.disconnect(connection, "Codex exceeded the protocol frame size limit.");
        return;
      }
      if (!line.trim()) {
        continue;
      }
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        this.disconnect(connection, "Codex sent an invalid JSON message.");
        return;
      }
      try {
        if (isObject(message) && this.dispatch(connection, message)) {
          continue;
        }
      } catch {
        // A malformed message payload can fail while the consumer decodes it.
      }
      if (this.connection === connection) {
        this.disconnect(connection, "Codex sent an invalid protocol message.");
      }
      return;
    }
  }

  private dispatch(connection: Connection, message: JsonObject): boolean {
    const { id, method, params, result, error } = message;
    const hasId = typeof id === "string" || (typeof id === "number" && Number.isSafeInteger(id));
    if (typeof method === "string") {
      if (!hasId) {
        if (isDefined(id)) {
          return false;
        }
        this.onMessage({ method, params, type: "notification" });
        return true;
      }
      let replied = false;
      this.onMessage({
        id,
        method,
        params,
        respond: (response) => {
          if (replied || this.connection !== connection) {
            return;
          }
          replied = true;
          this.write(connection, { id, ...response });
        },
        type: "request",
      });
      return true;
    }

    const hasResult = Object.hasOwn(message, "result");
    const hasError = Object.hasOwn(message, "error");
    if (!hasId || hasResult === hasError) {
      return false;
    }
    const pending = connection.pending.get(id);
    if (!pending) {
      return true;
    }
    connection.pending.delete(id);
    clearTimeout(pending.timer);
    if (hasResult) {
      pending.resolve(result);
    } else if (isObject(error) && typeof error.code === "number" && typeof error.message === "string") {
      pending.reject(new CodexRpcError(error.code, error.message));
    } else {
      pending.reject(new CodexConnectionError("Codex returned an invalid error response."));
      return false;
    }
    return true;
  }

  private disconnect(connection: Connection, message: string, terminate = true): void {
    if (this.connection !== connection) {
      return;
    }
    this.connection = null;
    const error = new CodexConnectionError(message);
    for (const pending of connection.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    connection.pending.clear();
    connection.child.stdin.end();
    if (terminate && connection.child.exitCode === null && connection.child.signalCode === null) {
      connection.child.kill("SIGTERM");
    }
    if (!this.closed) {
      this.onDisconnect(error);
    }
  }
}

export { CodexTransport, type IncomingMessage, type Methods, isObject };
