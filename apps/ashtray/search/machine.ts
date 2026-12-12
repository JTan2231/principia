import type { Predicate } from "./unicode";
import { end } from "./unicode";

type Assertion = (before: number, after: number) => boolean;
interface State {
  readonly accepts?: Predicate;
  readonly condition?: Assertion;
  readonly targets: readonly State[];
}
type Expression = (next: State) => State;
const finish: State = { targets: [] };
const maxStates = 300_000;
const maxSteps = 600_000;

// Compile backwards from the accepting state. A loop shares its continuation.
// The state limit applies to the expanded pattern, including counted repeats.
class Machine {
  private size = 0;
  private steps = 0;

  private state(node: State): State {
    this.size += 1;
    if (this.size > maxStates) { throw new Error("compiled regex exceeds size limit"); }
    return node;
  }

  public scalar(accepts: Predicate): Expression {
    return next => this.state({ accepts, targets: [next] });
  }

  public boundary(condition: Assertion): Expression {
    return next => this.state({ condition, targets: [next] });
  }

  public either(choices: readonly Expression[]): Expression {
    if (choices.length === 1) { return choices[0]; }
    return next => this.state({ targets: choices.map(choice => choice(next)) });
  }

  private optional(expression: Expression, extra: number, next: State): State {
    if (extra === Infinity) {
      const targets = [next];
      const loop = this.state({ targets });
      targets.push(expression(loop));
      return loop;
    }
    let tail = next;
    for (let count = 0; count < extra; count += 1) {
      tail = this.state({ targets: [next, expression(tail)] });
    }
    return tail;
  }

  public repeat(expression: Expression, min: number, max: number): Expression {
    if (min > max) { throw new Error("invalid repetition count range, the start must be <= the end"); }
    return next => {
      this.steps += min;
      if (this.steps > maxSteps) { throw new Error("compiled regex exceeds size limit"); }
      let tail = this.optional(expression, max - min, next);
      for (let count = 0; count < min; count += 1) { tail = expression(tail); }
      return tail;
    };
  }
}
const sequence = (parts: readonly Expression[]): Expression =>
  next => {
    let tail = next;
    for (let index = parts.length - 1; index >= 0; index -= 1) { tail = parts[index](tail); }
    return tail;
  };

// Follow each zero-width transition once per position, including empty loops.
// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Each transition adds states to this position's work set.
const advance = (current: Set<State>, before: number, after: number): Set<State> => {
  const next = new Set<State>();
  for (const state of current) {
    if (state === finish) { next.add(finish); }
    else if (state.accepts) {
      if (after !== end && state.accepts(after)) { next.add(state.targets[0]); }
    } else if (!state.condition || state.condition(before, after)) {
      for (const target of state.targets) { current.add(target); }
    }
  }
  return next;
};
const matcher = (expression: Expression): ((text: string) => boolean) => {
  const start = expression(finish);
  return text => {
    let active = new Set<State>();
    let previous = end;
    for (const scalar of text) {
      const after = scalar.codePointAt(0) ?? end;
      active = advance(active.add(start), previous, after);
      if (active.has(finish)) { return true; }
      previous = after;
    }
    return advance(active.add(start), previous, end).has(finish);
  };
};
export { type Assertion, type Expression, Machine, matcher, sequence };
