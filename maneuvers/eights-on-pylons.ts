import { Operation, Pattern as layout } from "@/simulation/layout.generated";
import { invoke } from "@/simulation/wasm";
import { pack } from "@/simulation/records";
/**
 * Denker, See How It Flies §16.17.2, constant-airspeed case. World coordinates in thousands of feet:
 * +x east, +z south, wind from the north. Each pylon is a focus of its ellipse. Air velocity is
 * perpendicular to the pylon radius, while ground velocity includes wind. AFH 7-14–7-17 supplies the sequence.
 */
export const AIRSPEED_KT = 100;
export const PYLON_X = 2.4;
export const PHASES = ["Entry", "Pylon A", "Crossover", "Pylon B", "Exit"] as const;

export function makePattern(windKt: 0 | 15) {
  const data = new Float64Array(layout.length);
  pack(data, 0, layout, { wind: windKt, airspeed: AIRSPEED_KT, pylon: PYLON_X, seconds: 0 });
  invoke(Operation.flightPattern, data);
  const field = (key: (typeof layout)[number]) => data[layout.indexOf(key)];
  const starts = [0, field("first"), field("middle"), field("second"), field("exit")];
  const duration = field("duration");
  function sample(seconds: number) {
    data[layout.indexOf("seconds")] = seconds;
    invoke(Operation.flightPattern, data);
    const pylonX = field("pylonX");
    return {
      phase: field("phase"),
      x: field("x"),
      z: field("z"),
      altitudeFt: field("altitudeFt"),
      groundspeedKt: field("groundspeedKt"),
      yaw: field("yaw"),
      roll: field("roll"),
      pylonX: Number.isNaN(pylonX) ? null : pylonX,
    };
  }
  return { starts, duration, sample };
}
export type Pattern = ReturnType<typeof makePattern>;
