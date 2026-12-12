import bytes from "./wasm.generated.ts";

interface Kernel {
  memory: WebAssembly.Memory;
  scratch(): number;
  gdu_scratch(): number;
  airplane_gdu(mfd: number, input: number, bytes: number, output: number, capacity: number): number;
  airplane_sim(op: number, pointer: number, count: number): number;
}

let kernel: Kernel | undefined;
// A synchronous call with no callbacks or imports. Never retain a view across
// a call since a Wasm allocation can replace the underlying ArrayBuffer.
function instance() {
  if (!kernel) {
    const module = new WebAssembly.Module(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)));
    kernel = new WebAssembly.Instance(module).exports as unknown as Kernel;
  }
  return kernel;
}

export function invoke(op: number, data: Float64Array) {
  if (data.length > 4096) throw Error("Simulation record too large");
  const { memory, scratch, airplane_sim } = instance();
  const address = scratch();
  new Float64Array(memory.buffer, address, data.length).set(data);
  if (!airplane_sim(op, address, data.length)) throw Error("Invalid simulation record " + op);
  data.set(new Float64Array(memory.buffer, address, data.length));
}

// Only the web host allocates this arena. The same Rust entry point accepts
// Swift-owned buffers for each window. Copy before calling any canvas code.
export function displayList(json: string, mfd: boolean) {
  const { memory, gdu_scratch, airplane_gdu } = instance();
  const address = gdu_scratch();
  const capacity = 32768;
  const { read, written } = new TextEncoder().encodeInto(json, new Uint8Array(memory.buffer, address, capacity * 4));
  if (read !== json.length) throw Error("GDU input too large");
  const count = airplane_gdu(Number(mfd), address, written, address, capacity);
  if (!count) throw Error("Invalid GDU display data");
  return new Uint32Array(memory.buffer, address, count).slice();
}
