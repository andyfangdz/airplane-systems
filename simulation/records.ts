import { invoke } from "./wasm";
// Names come from the Rust record declarations. Scalars cross as IEEE-754
// doubles, preserving unbounded timers and the no-fuel lambda value.
export function pack(data: Float64Array, offset: number, fields: readonly string[], source: object) {
  const record = source as Record<string, number | boolean | undefined>;
  for (const key of fields) data[offset++] = Number(record[key]);
  return offset;
}
export function unpack(data: Float64Array, offset: number, fields: readonly string[], target: object) {
  const record = target as Record<string, number | boolean | undefined>;
  for (const key of fields) {
    const value = data[offset++];
    if (!Number.isNaN(value)) record[key] = typeof record[key] === "boolean" ? !!value : value;
  }
  return offset;
}

// Each writable record remains owned by its own simulation (including walk
// forks). Inputs are copied in once and never written back to store snapshots.
type RecordBinding = readonly [readonly string[], object];
export function exchange(
  op: number,
  outputs: RecordBinding[],
  inputs: RecordBinding[] = [],
  tables: readonly number[] = [],
) {
  const all = [...outputs, ...inputs];
  const data = new Float64Array(all.reduce((n, [fields]) => n + fields.length, tables.length));
  let offset = 0;
  for (const [fields, source] of all) offset = pack(data, offset, fields, source);
  data.set(tables, offset);
  invoke(op, data);
  offset = 0;
  for (const [fields, target] of outputs) offset = unpack(data, offset, fields, target);
}

// Preserve referential identity for selectors when a state machine has
// nothing to publish. Unlike sparse records, NaN can also clear a timer.
export function transition<S extends string, I extends string>(
  op: number,
  fields: readonly S[],
  state: Record<S, number | boolean>,
  inputs: readonly I[],
  input: Record<I, number | boolean>,
) {
  const data = new Float64Array(fields.length + inputs.length);
  pack(data, 0, fields, state);
  pack(data, fields.length, inputs, input);
  invoke(op, data);
  let changed = false;
  for (const [n, key] of fields.entries()) {
    const before = state[key],
      after = data[n];
    if (Object.is(Number(before), after)) continue;
    state[key] = typeof before === "boolean" ? !!after : after;
    changed = true;
  }
  return changed;
}
