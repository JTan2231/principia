class CodexRpcError extends Error {
  public readonly code: number;

  public override readonly name = "CodexRpcError";

  public constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const isMissingThread = (error: unknown, threadId: string): boolean =>
  error instanceof CodexRpcError && error.message === `thread not loaded: ${threadId}`;

export { CodexRpcError, isMissingThread };
