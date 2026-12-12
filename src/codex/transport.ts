import type { JsonObject, RequestSignal } from "./rpc-requests";
import { RpcRequests, isObject } from "./rpc-requests";
import { spawnServer, stopServer, waitForExit } from "./server-process";
import { ActiveTurns } from "./active-turns";
import type { ChildOptions } from "./server-process";
import { CodexConnectionError } from "./connection-error";
import { CodexFrames } from "./frames";
import type { CodexJobs } from "#src/shared/active-jobs";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Methods } from "./rpc-methods";
import type { RequestId } from "./generated/RequestId";
import type { TurnOrigin } from "./active-turns";
import { isDefined } from "#src/shared/optional";

interface RpcError {
  readonly code: number;
  readonly message: string;
}
interface Connection {
  child: ReturnType<typeof spawnServer>;
  frames: CodexFrames;
  turns: ActiveTurns;
  ready: Promise<void>;
  pending: RpcRequests;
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

const isRequestId = (id: unknown): id is RequestId =>
  typeof id === "string" || (typeof id === "number" && Number.isSafeInteger(id));

class CodexTransport {
  private readonly options: ChildOptions;
  private readonly onMessage: (message: IncomingMessage) => void;
  private readonly onDisconnect: (error: Readonly<CodexConnectionError>) => void;

  private connection?: Connection;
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

    const connection = this.startChild();
    this.connection = connection;
    this.listen(connection);
    this.options.onJobsChanged();
    connection.ready = this.initialize(connection);
    return connection.ready;
  }

  public activeJobs(): CodexJobs {
    const { connection } = this;
    return { pid: connection?.child.pid, turns: connection?.turns.list() ?? [] };
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The pinned turn contract contains recursive JSON schemas.
  public async startTurn(params: Methods["turn/start"][0], origin: TurnOrigin): Promise<Methods["turn/start"][1]> {
    const { connection } = this;
    if (!connection) {
      throw new CodexConnectionError("Codex is offline.");
    }
    await connection.ready;
    const structured = isDefined(params.outputSchema) && params.outputSchema !== null;
    return connection.turns.start(params.threadId, { clientId: params.clientUserMessageId, origin, structured }, async () => this.sendRequest(connection, "turn/start", params));
  }

  private startChild(): Connection {
    const child = spawnServer(this.options);
    const connection: Connection = {
      child,
      frames: new CodexFrames(),
      pending: new RpcRequests(),
      ready: Promise.resolve(),
      turns: new ActiveTurns(this.options.onJobsChanged),
    };
    return connection;
  }

  private listen(connection: Connection): void {
    const { child } = connection;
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
    ...[params]: [Methods[Method][0]] extends [undefined] ? [params?: undefined] : [Methods[Method][0]]
  ): Promise<Methods[Method][1]> {
    const { connection } = this;
    if (!connection) {
      throw new CodexConnectionError("Codex is offline.");
    }
    await connection.ready;
    return this.sendRequest(connection, method, params);
  }

  public async namingRequest<Method extends "thread/read" | "thread/name/set">(
    method: Method, params: Methods[Method][0], signal: RequestSignal,
  ): Promise<Methods[Method][1]> {
    const { connection } = this;
    if (!connection) {
      throw new CodexConnectionError("Codex is offline.");
    }
    await connection.ready;
    this.nextRequestId += 1;
    const id = `principia-${this.nextRequestId}`;
    const result = await connection.pending.startCancelable(id, () => {
      this.write(connection, { id, method, params });
    }, signal);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The request ID selects the pinned method contract.
    return result as Methods[Method][1];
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

    await waitForExit(child);
  }

  private async sendRequest<Method extends keyof Methods>(
    connection: Connection,
    method: Method,
    params: Methods[Method][0],
  ): Promise<Methods[Method][1]> {
    this.nextRequestId += 1;
    const id = `principia-${this.nextRequestId}`;
    const result = await connection.pending.start(
      id,
      () => {
        this.write(connection, { id, method, params });
      },
      () => {
        const message = `Codex did not answer ${method}.`;
        if (method === "account/rateLimits/read") {
          connection.pending.reject(id, new Error(message));
        } else {
          this.disconnect(connection, message);
        }
      },
    );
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
    try {
      for (const line of connection.frames.read(chunk)) {
        if (!this.readFrame(connection, line) || this.connection !== connection) {
          return;
        }
      }
    } catch {
      this.disconnect(connection, "Codex exceeded the protocol frame size limit.");
    }
  }

  private readFrame(connection: Connection, line: string): boolean {
    if (!line.trim()) {
      return true;
    }
    try {
      const message: unknown = JSON.parse(line);
      return this.readMessage(connection, message);
    } catch {
      this.disconnect(connection, "Codex sent an invalid JSON message.");
      return false;
    }
  }

  private readMessage(connection: Connection, message: unknown): boolean {
    try {
      if (isObject(message) && this.dispatch(connection, message)) {
        return true;
      }
    } catch {
      // A malformed notification can fail while its consumer decodes it.
    }
    this.disconnect(connection, "Codex sent an invalid protocol message.");
    return false;
  }

  private dispatch(connection: Connection, message: JsonObject): boolean {
    const { id, method, params } = message;
    if (typeof method !== "string") {
      return isRequestId(id) && connection.pending.receive(id, message);
    }
    if (isRequestId(id)) {
      this.onMessage({ id, method, params, respond: this.responder(connection, id), type: "request" });
      return true;
    }
    if (!isDefined(id)) {
      connection.turns.receive(method, params);
      this.onMessage({ method, params, type: "notification" });
    }
    return !isDefined(id);
  }

  private responder(connection: Connection, id: RequestId): Extract<IncomingMessage, { type: "request" }>["respond"] {
    let replied = false;
    return (response) => {
      if (!replied && this.connection === connection) {
        replied = true;
        this.write(connection, { id, ...response });
      }
    };
  }

  private disconnect(connection: Connection, message: string, terminate = true): void {
    if (this.connection !== connection) {
      return;
    }
    delete this.connection;
    this.options.onJobsChanged();
    const error = new CodexConnectionError(message);
    connection.pending.disconnect(error);
    stopServer(connection.child, terminate);
    if (!this.closed) {
      this.onDisconnect(error);
    }
  }
}

export { CodexTransport, type IncomingMessage };
