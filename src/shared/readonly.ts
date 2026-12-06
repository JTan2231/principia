// Preserve union members, array elements, and tuples when a caller lends data for reading.
type DeepReadonly<Value> = Value extends (...args: readonly never[]) => unknown
  ? Value
  : Value extends object
    ? { readonly [Key in keyof Value]: DeepReadonly<Value[Key]> }
    : Value;

export type { DeepReadonly };
