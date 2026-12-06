const MAX_FRAME_BYTES = 33_554_432;

class CodexFrames {
  private fragments: string[] = [];
  private bytes = 0;

  public *read(chunk: string): Generator<string> {
    const parts = chunk.split("\n");
    const tail = parts.pop() ?? "";
    for (const part of parts) {
      this.append(part);
      const line = this.fragments.join("");
      this.fragments = [];
      this.bytes = 0;
      yield line;
    }
    this.append(tail);
  }

  private append(part: string): void {
    this.bytes += Buffer.byteLength(part);
    if (this.bytes > MAX_FRAME_BYTES) {
      throw new Error("Codex exceeded the protocol frame size limit.");
    }
    if (part) {
      this.fragments.push(part);
    }
  }
}

export { CodexFrames };
