import { now } from "./draw";
import type { Gauge, MfdData, PfdData } from "./types";

// Aircraft supply the POH-specific ranges, indications and printed formats.
// Materialize formatter callbacks before crossing the Wasm or native boundary.
function gaugeInput(g: Gauge): object {
  const { fmt, side, ...gauge } = g;
  return {
    ...gauge,
    digits: fmt && g.value != null ? fmt(g.value) : undefined,
    digits2: fmt && g.value2 != null ? fmt(g.value2) : undefined,
    side: side && gaugeInput(side),
  };
}

export function displayJSON(d: PfdData | MfdData) {
  return JSON.stringify({ ...d, t: d.t ?? now(), eis: "eis" in d ? d.eis.map(gaugeInput) : undefined });
}
