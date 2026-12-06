import { RpcRequests, isObject } from "./rpc-requests";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { CodexConnectionError } from "./connection-error";
import type { DeepReadonly } from "#src/shared/readonly";
import type { JsonObject } from "./rpc-requests";
import type { Methods } from "./rpc-methods";
import type { RequestId } from "./generated/RequestId";
import { isDefined } from "#src/shared/optional";
import { spawn } from "node:child_process";

interface ChildOptions {
  readonly binary: string;
  readonly codexHome: string;
  readonly cwd: string;
}
interface RpcError {
  readonly code: number;
  readonly message: string;
}
interface Connection {
  child: ChildProcessWithoutNullStreams;
  buffer: string;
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

const MAX_FRAME_LENGTH = 33_554_432;
const CHILD_SHUTDOWN_MS = 1000;

const childEnvironment = (codexHome: string): Record<string, string> => {
  const env: Record<string, string> = { CODEX_HOME: codexHome };
  for (const name of ["HOME", "USER", "LOGNAME", "PATH", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"]) {
    const value = Bun.env[name];
    if (isDefined(value)) {
      env[name] = value;
    }
  }
  return env;
};

const waitForExit = async (child: Readonly<Pick<ChildProcessWithoutNullStreams, "once" | "kill">>): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => {
    child.kill("SIGKILL");
    resolve(true);
  }, CHILD_SHUTDOWN_MS);
  child.once("close", () => {
    clearTimeout(timer);
    resolve(true);
  });
  await promise;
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
    connection.ready = this.initialize(connection);
    return connection.ready;
  }

  private startChild(): Connection {
    const child = spawn(this.options.binary, ["app-server", "--listen", "stdio://"], {
      cwd: this.options.cwd,
      env: childEnvironment(this.options.codexHome),
      stdio: ["pipe", "pipe", "pipe"],
    });
    const connection: Connection = {
      buffer: "",
      child,
      pending: new RpcRequests(),
      ready: Promise.resolve(),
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
        this.disconnect(connection, `Codex did not answer ${method}.`);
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
    const lines = (connection.buffer + chunk).split("\n");
    connection.buffer = lines.pop() ?? "";
    if (connection.buffer.length > MAX_FRAME_LENGTH) {
      this.disconnect(connection, "Codex exceeded the protocol frame size limit.");
      return;
    }
    for (const line of lines) {
      if (this.connection !== connection || !this.readFrame(connection, line)) {
        return;
      }
    }
  }

  private readFrame(connection: Connection, line: string): boolean {
    if (line.length > MAX_FRAME_LENGTH) {
      this.disconnect(connection, "Codex exceeded the protocol frame size limit.");
      return false;
    }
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
    if (isDefined(id)) {
      return false;
    }
    this.onMessage({ method, params, type: "notification" });
    return true;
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
    const error = new CodexConnectionError(message);
    connection.pending.disconnect(error);
    connection.child.stdin.end();
    if (terminate && connection.child.exitCode === null && connection.child.signalCode === null) {
      connection.child.kill("SIGTERM");
    }
    if (!this.closed) {
      this.onDisconnect(error);
    }
  }
}

export { CodexTransport, type IncomingMessage };
