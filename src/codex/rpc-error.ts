class CodexRpcError extends Error {
  public readonly code: number;

  public override readonly name = "CodexRpcError";

  public constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export { CodexRpcError };
