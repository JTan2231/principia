const maxNesting = 250;

class Scanner {
  private readonly input: readonly string[];
  private offset = 0;
  public flags = "iu";
  // oxlint-disable-next-line typescript/no-misused-spread -- The regex grammar operates on Unicode scalar values.
  public constructor(source: string) { this.input = [...source]; }

  public get position(): number { return this.offset; }
  public peek(offset = 0): string { return this.input[this.offset + offset] ?? ""; }
  public take(): string {
    const char = this.peek();
    if (!char) { throw new Error("unexpected end of pattern"); }
    this.offset += 1;
    return char;
  }
  public eat(token: string): boolean {
    if (this.peek() !== token) { return false; }
    this.offset += 1;
    return true;
  }
  public skip(): void {
    if (!this.flags.includes("x")) { return; }
    while (this.peek()) {
      if (this.eat("#")) {
        while (this.peek() && !this.eat("\n")) { this.take(); }
      } else if (/\p{White_Space}/u.test(this.peek())) { this.take(); }
      else { break; }
    }
  }
  public until(delimiter: string): string {
    let text = "";
    while (this.peek() && this.peek() !== delimiter) { text += this.take(); }
    if (!this.eat(delimiter)) { throw new Error(`expected '${delimiter}'`); }
    return text;
  }
  public consume(match: Readonly<RegExp>): string {
    let value = "";
    while (this.peek() && match.test(this.peek())) { value += this.take(); }
    return value;
  }
}
export { Scanner, maxNesting };
