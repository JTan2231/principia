export class CodexRpcError extends Error {
  override readonly name = "CodexRpcError";

  constructor(readonly code: number, message: string) {
    super(message);
  }
}
