/**
 * The governor, its propeller and the engine driving them, as pure functions of the spec and a mutable state.
 *
 * Flyweights on the governor's drive shaft lift the pilot valve with a force that grows with the square of speed; the
 * speeder spring, compressed by the propeller control, pushes it down. Where they balance is the set speed, and the
 * valve sits centred over the metering port: on speed. Faster, the flyweights tilt out and raise the valve
 * (overspeed); slower, the spring lowers it (underspeed). Off centre, the valve opens the port to the propeller line,
 * either to the gear pump's boosted oil or to drain (FAA-H-8083-32B pp. 7-9 to 7-11).
 *
 * Which way oil moves the blades depends on the hub. The SR20's Hartzell hub is driven to high pitch by oil, and the
 * blades' centrifugal twisting moment and a spring return them to low pitch when it drains (SR20 AMM 61-10 p. 1,
 * Figure 7-24); there the governor sends oil on an overspeed. A counterweighted hub works the other way, oil to low
 * pitch and counterweights to high, the arrangement the handbook describes (p. 7-11): oil goes on an underspeed. The
 * governor is the same; only its porting is matched to the hub.
 *
 * The engine is a torque source set by the throttle (the IO-390's rated torque at full throttle), the propeller the
 * one in engines/model/propeller.ts. See the spec for which numbers are published and which are model constants.
 */
import { Operation, Governor, GovernorInput } from "@/simulation/layout.generated";
import { pack, unpack } from "@/simulation/records";
import { invoke } from "@/simulation/wasm";
import type { GovernorSpec } from "./spec";

const HP_W = 745.7;

export type Hub = "high" | "low";

export interface Controls {
  /** Propeller control: 0 = low rpm (aft) … 1 = high rpm (forward). */
  lever: number;
  /** Throttle 0 (idle) … 1 (full). */
  throttle: number;
  /** True airspeed the airplane is heading for, knots (it gets there at `KT_PER_S`). */
  kt: number;
}

export interface Failures {
  /** No engine oil reaches the governor. */
  oilLoss: boolean;
  /** Governor gear pump worn: little flow. */
  wornPump: boolean;
  /** Pilot valve sticking in its bore. */
  stickyValve: boolean;
  /** Speeder spring broken. */
  brokenSpring: boolean;
  /** Relief valve stuck open. */
  reliefStuck: boolean;
}

export type Mode = "under" | "on" | "over";

export interface History {
  t: number[];
  rpm: number[];
  set: number[];
  beta: number[];
}

export interface GovState {
  t: number;
  /** Engine (and propeller) rpm. */
  rpm: number;
  /** True airspeed, knots. */
  kt: number;
  /** Pilot valve position from centre, mm: + up (overspeed), − down (underspeed). */
  x: number;
  /** Oil in the hub cylinder, as a fraction of the piston's stroke. */
  p: number;
  /** Blade angle at 75 % radius, degrees. */
  beta: number;
  setRpm: number;
  /** Forces on the pilot valve, N. */
  flyweightN: number;
  springN: number;
  /** Flyweight tilt for drawing, −1 (in) … 1 (out). */
  tilt: number;
  /** Engine oil pressure at the governor's inlet, the governor pump's output, the hub cylinder's, psi. */
  inletPsi: number;
  pumpPsi: number;
  hubPsi: number;
  /** The relief valve is open (pump oil returning to the inlet). */
  relief: boolean;
  /** Metering port opening, −1 (to drain) … 1 (to the pump), and the oil flow into the hub, strokes per second. */
  port: number;
  flow: number;
  mode: Mode;
  engineHp: number;
  /** Shaft angles for drawing, revolutions (wrapped). */
  crankRev: number;
  govRev: number;
  hist: History;
}

export const defaultControls = (): Controls => ({ lever: 1, throttle: 1, kt: 0 });

export const noFailures = (): Failures => ({
  oilLoss: false,
  wornPump: false,
  stickyValve: false,
  brokenSpring: false,
  reliefStuck: false,
});

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Governor set speed (engine rpm) for a propeller-control position. */
export const setRpm = (spec: GovernorSpec, lever: number) =>
  spec.propeller.governorMinRpm + clamp(lever, 0, 1) * (spec.engine.ratedRpm - spec.propeller.governorMinRpm);

/** Flyweight force on the pilot valve at an engine rpm, N (∝ governor speed²). */
export const flyweightForce = (spec: GovernorSpec, rpm: number) =>
  spec.model.flyweightN * (Math.max(rpm, 0) / spec.engine.ratedRpm) ** 2;

/** Speeder spring compression (mm) with the valve centred, for a propeller-control position. */
export const springSet = (spec: GovernorSpec, lever: number) =>
  flyweightForce(spec, setRpm(spec, lever)) / spec.model.springRate;

/** Blade angle for a hub fill. */
export function bladeAngle(spec: GovernorSpec, hub: Hub, p: number) {
  const { fineDeg, coarseDeg } = spec.propeller;
  return hub === "high" ? fineDeg + p * (coarseDeg - fineDeg) : coarseDeg - p * (coarseDeg - fineDeg);
}

/** Hub fill for a blade angle. */
export function fillFor(spec: GovernorSpec, hub: Hub, beta: number) {
  const { fineDeg, coarseDeg } = spec.propeller;
  const f = (beta - fineDeg) / (coarseDeg - fineDeg);
  return clamp(hub === "high" ? f : 1 - f, 0, 1);
}

/** Pressure (psi) the blades' return force puts on the oil in the hub. */
export function returnPsi(spec: GovernorSpec, hub: Hub, rpm: number) {
  const m = spec.model;
  return m.returnPsi * (Math.max(rpm, 0) / spec.engine.ratedRpm) ** 2 + (hub === "high" ? m.springPsi : 0);
}

/** Rated torque, N·m. */
const ratedTorque = (spec: GovernorSpec) => (spec.engine.ratedHp * HP_W) / ((spec.engine.ratedRpm * 2 * Math.PI) / 60);

/**
 * Engine torque (N·m): idle to rated torque with the throttle, falling away above rated rpm. A simplification: the
 * IO-390 simulation (engines/) models the engine itself.
 */
export function engineTorque(spec: GovernorSpec, throttle: number, rpm: number) {
  const over = Math.max(0, rpm - spec.engine.ratedRpm) / 1500;
  return (0.06 + 0.94 * clamp(throttle, 0, 1)) * ratedTorque(spec) * Math.max(0, 1 - over * over);
}

export const propDiameter = (spec: GovernorSpec) => (spec.propeller.diameterIn * 2.54) / 100;

export function initialState(spec: GovernorSpec, hub: Hub = "high", c: Controls = defaultControls()): GovState {
  const set = setRpm(spec, c.lever);
  return {
    t: 0,
    rpm: set,
    kt: c.kt,
    x: 0,
    p: fillFor(spec, hub, spec.propeller.fineDeg + 4),
    beta: spec.propeller.fineDeg + 4,
    setRpm: set,
    flyweightN: flyweightForce(spec, set),
    springN: flyweightForce(spec, set),
    tilt: 0,
    inletPsi: 0,
    pumpPsi: 0,
    hubPsi: 0,
    relief: false,
    port: 0,
    flow: 0,
    mode: "on",
    engineHp: 0,
    crankRev: 0,
    govRev: 0,
    hist: { t: [], rpm: [], set: [], beta: [] },
  };
}

/** How fast the airspeed changes, knots per second: an airplane gains or loses speed gradually. */
export const KT_PER_S = 6;

/** Seconds of history kept for the chart. */
export const HIST_S = 30;

export function step(spec: GovernorSpec, s: GovState, c: Controls, hub: Hub, f: Failures, dt: number) {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  const h = s.hist;
  // Reserve room for all 10 Hz chart samples within the host's time step.
  const offset = Governor.length + GovernorInput.length;
  const data = new Float64Array(offset + 4 * (2 + Math.ceil(Math.min(dt, HIST_S) * 10)));
  pack(data, 0, Governor, s);
  pack(data, Governor.length, GovernorInput, {
    ...spec.engine,
    ...spec.propeller,
    ...f,
    ...spec.model,
    ...c,
    dt,
    oilMax: spec.engine.oilPsi.max,
    reliefPsi: spec.handbook.reliefPsi.value,
    high: hub === "high",
    worn: f.wornPump,
    diameter: propDiameter(spec),
    ktRate: KT_PER_S,
    history: HIST_S,
    lastSample: h.t.at(-1) ?? -Infinity,
  });
  invoke(Operation.componentsGovernor, data);
  unpack(data, 0, Governor, s);
  const mode = data[Governor.length + GovernorInput.indexOf("mode")];
  s.mode = mode > 0 ? "over" : mode < 0 ? "under" : "on";
  const samples = data[Governor.length + GovernorInput.indexOf("samples")];
  for (let j = 0; j < samples; j++) {
    const i = offset + j * 4;
    h.t.push(data[i]);
    h.rpm.push(data[i + 1]);
    h.set.push(data[i + 2]);
    h.beta.push(data[i + 3]);
    while (h.t.length && data[i] - h.t[0] > HIST_S) {
      h.t.shift();
      h.rpm.shift();
      h.set.shift();
      h.beta.shift();
    }
  }
}

/** Run for `seconds` (tests and set-ups). */
export function run(spec: GovernorSpec, s: GovState, c: Controls, hub: Hub, f: Failures, seconds: number) {
  for (let t = 0; t < seconds; t += 0.05) step(spec, s, c, hub, f, 0.05);
  return s;
}
