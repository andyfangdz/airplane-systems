// Use the web build to validate the unmodified Apple adapter in Node.
// A Swift test separately exercises this interface against the native library.
import { createRequire } from "node:module";
export function nodeSimulation() {
  const { invoke } = createRequire(import.meta.url)("./wasm.ts");
  return {
    __airplaneSim(op, data) {
      invoke(op, data);
      return true;
    },
  };
}
