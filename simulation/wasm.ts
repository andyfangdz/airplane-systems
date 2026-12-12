import bytes from "./wasm.generated.ts";

interface Kernel {
  memory: WebAssembly.Memory;
  scratch(): number;
  airplane_sim(op: number, pointer: number, count: number): number;
}

let kernel: Kernel | undefined;
// A synchronous call with no callbacks or imports. Never retain a view across
// a call since a Wasm allocation can replace the underlying ArrayBuffer.
export function invoke(op: number, data: Float64Array) {
  if (!kernel) {
    const module = new WebAssembly.Module(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)));
    kernel = new WebAssembly.Instance(module).exports as unknown as Kernel;
  }
  if (data.length > 4096) throw Error("Simulation record too large");
  const { memory, scratch, airplane_sim } = kernel;
  const address = scratch();
  new Float64Array(memory.buffer, address, data.length).set(data);
  if (!airplane_sim(op, address, data.length)) throw Error("Invalid simulation record " + op);
  data.set(new Float64Array(memory.buffer, address, data.length));
}
