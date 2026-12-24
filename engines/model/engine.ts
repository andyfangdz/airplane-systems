/**
 * The engine simulation: controls, environment and failures in; a mutable state advanced by `step(dt)`.
 * Everything is a pure function of the spec and the objects passed in (no module state), so tests and the page can
 * run as many engines as they like.
 *
 * The shared Rust integrator is in simulation/src/engine.rs. rust.ts maps
 * the same objects and spec calibration tables to native and Wasm records.
 */
import type { EngineSpec, Side } from "../types";
import { atmosphere, cToF } from "./atmosphere";
import { phaseOf } from "./cycle";
import type { Pump } from "./accelerator-pump";
import { inductionCal } from "./induction";
import { AFR_STOICH, mixturePower } from "./mixture";
import { chartFuelFlow, fullRichWeight, grossIndicatedHp, seaLevelLines } from "./performance";
import { advanceEngine } from "./rust";

export type MagSwitch = "OFF" | "R" | "L" | "BOTH" | "START";

export interface Controls {
  /** 0 idle stop … 1 full throttle. */
  throttle: number;
  /** 0 idle cut-off … 1 full rich. */
  mixture: number;
  /** Propeller control: 0 low rpm … 1 high rpm (full increase). */
  prop: number;
  mags: MagSwitch;
  boost: boolean;
  /** Alternate induction air (unfiltered, from inside the cowling): injected engines. */
  altAir: boolean;
  /** Carburetor heat 0 (cold, filtered ram air) … 1 (full hot, from the exhaust heater muff): carbureted engines. */
  carbHeat: number;
  /** HIGH BOOST/PRIME selected on a three-position pump switch (which sets `boost` too); subject to the spec's lockout. */
  highBoost?: boolean;
}

export interface Environment {
  /** Pressure altitude, ft. */
  altFt: number;
  /** Deviation from standard temperature, °C. */
  isaDevC: number;
  /** True airspeed, kt (0 = ground run). */
  tasKt: number;
  /** Oil in the sump, US quarts. */
  oilQt: number;
  /** Relative humidity of the outside air, 0 … 1 (carburetor icing). */
  humidity: number;
}

export interface Failures {
  magL: boolean;
  magR: boolean;
  /** Fouled plugs, by cylinder index: [top, bottom]. */
  plugs: [boolean, boolean][];
  /** Nozzle blockage, by cylinder index, 0 … 1. */
  nozzle: number[];
  /** Engine-driven fuel pump failed (the boost pump can still supply the servo). */
  fuelPump: boolean;
  /** Induction air filter blocked (alternate air restores flow). */
  filter: boolean;
  /** Starter inoperative. */
  starter: boolean;
  /** Starter stuck engaged: its solenoid stays closed and the pinion in mesh after the switch leaves START. */
  starterStuck: boolean;
  /** Leak in an intake pipe (a split hose, a loose clamp), by cylinder index, 0 … 1: unmetered air into that cylinder. */
  intakeLeak: number[];
  // Turbo-system failures: present (false or null) only for a spec with `turbo` (see noFailures).
  /** Wastegate seized open or closed (null: free): it stays put whatever the actuator, its oil or the spring do. */
  wastegateSeized?: "open" | "closed" | null;
  /** Wastegate actuator oil supply lost (the spring opens the gate). */
  wastegateOil?: boolean;
  /** Oil leaking overboard from the turbocharger oil system. */
  oilLeak?: boolean;
  /** Leak between the compressors and the throttle. */
  inductionLeak?: boolean;
  /** Intercooler leak, by side [L, R]. */
  intercoolerLeak?: [boolean, boolean];
  /** Exhaust leak upstream of the turbines. */
  exhaustLeak?: boolean;
  /** Turbocharger internal failure, by side [L, R]. */
  turboInternal?: [boolean, boolean];
  /** Differential controller misadjusted (set point shifted by `turbo.controller.misadjustInHg`). */
  controllerMisadjust?: boolean;
  /** TIT probe failed, by side [L, R]. */
  titProbe?: [boolean, boolean];
}

export interface CylState {
  /** Fuel film in the intake port, lb. */
  puddle: number;
  /** Fuel into the cylinder, lb/h. */
  fuel: number;
  lambda: number;
  /** Plugs firing (0, 1, 2). */
  plugs: number;
  /** Fraction of best-power work this cylinder does (0 dead … ~1). */
  work: number;
  /** Gross indicated hp. */
  hp: number;
  egt: number;
  cht: number;
}

export interface EngineState {
  t: number;
  rpm: number;
  /** Crank angle, 0 … 720 (two revolutions: the cycle). */
  crank: number;
  map: number;
  /** Air and metered fuel flow, lb/h. */
  air: number;
  fuel: number;
  /** The part of `air` that came through the throttle body (the rest leaked into the intake unmetered), lb/h. */
  meteredAir: number;
  nozzlePsi: number;
  fuelPsi: number;
  /** Brake hp, % of rated, torque N·m, gross indicated hp. */
  hp: number;
  pct: number;
  torque: number;
  gross: number;
  frictionHp: number;
  cyl: CylState[];
  oilT: number;
  oilP: number;
  /** Heat the oil cooler rejects, Btu/min. */
  coolerBtu: number;
  /** Fraction of oil flow through the cooler (thermostatic valve). */
  coolerValve: number;
  beta: number;
  propInteg: number;
  /** Starter energized, its pinion in mesh with the ring gear. */
  starterEngaged: boolean;
  /** Seconds the starter has been engaged in the current attempt. */
  starterS: number;
  /** Something is burning. */
  running: boolean;
  /** 0 smooth … 1 very rough (dead cylinders, misfire, single plug). */
  rough: number;
  /** Governor set speed and whether it is governing. */
  govRpm: number;
  governing: boolean;
  /** Induction source pressure and temperature (the compressor inlet for a turbocharged spec). */
  inletInHg: number;
  inletC: number;
  oatC: number;
  /** Carburetor: fuel in the float bowl (lb), mixture-chamber temperature (°C), fraction of the bore iced, and melt
   * water being ingested (0 … 1); the last throttle position for legacy accelerator-pump checkpoints. */
  bowl: number;
  carbC: number;
  ice: number;
  melt: number;
  lastThrottle: number;
  /** Carburetor accelerator-pump memory and actual discharge; absent on injected engines and older checkpoints. */
  accelerator?: Pump;
  // Turbocharged engines. initialState sets the neutral value each comment gives; an engine without `turbo` keeps it.
  /** Upper-deck (throttle-inlet) pressure, inHg. Neutral: the inlet pressure. */
  deckInHg?: number;
  /** Wastegate position, 0 closed … 1 open; 1 when stopped or without oil. Neutral: 1. */
  gate?: number;
  /** Controller bleed (0 … 1) and wastegate actuator oil pressure (psi). Neutral: 0. */
  bleed?: number;
  pActPsi?: number;
  /** Turbocharger shaft speed by side [L, R], rpm, display only. Neutral: [0, 0]. */
  turboRpm?: [number, number];
  /** Compressor discharge and manifold air (after the intercooler), °C. Neutral: the inlet temperature. */
  compressorOutC?: number;
  matC?: number;
  /** Turbine-inlet (exhaust) pressure, inHg. Neutral: outside air pressure. */
  turbineInletInHg?: number;
  /** Turbine inlet temperature by side [L, R], °F. Neutral: outside air. */
  tit?: [number, number];
  /** Seconds above the continuous TIT limit (the transient timer). Neutral: 0. */
  titOverS?: number;
  /** Seconds above continuous TIT per side, independent of probe failures; populated by step (POH 3-31). */
  titProbeOverS?: [number, number];
  /** Overboost relief valve open. Neutral: false. */
  reliefOpen?: boolean;
  /** Automatic alternate-air door open. Neutral: false. */
  altAirOpen?: boolean;
  /** Previous turbo step's deck leakage and relief flow, kg/s. Neutral: absent (read as 0). */
  deckLossKgS?: number;
  /** Oil lost to leaks this run, qt. Neutral: 0. */
  oilLossQt?: number;
  /** HIGH BOOST actually running (after the lockout). Neutral: false. */
  highBoostOn?: boolean;
  /** The manifold pressure a turbocharged spec's metering reads as its throttle-angle stand-in (turbo.ts
   * `turboMetering`): the MAP without an intake leak. Set by `step` for a turbocharged spec only; absent, `map`. */
  meterMapInHg?: number;
  /** The leaning flag's timer (alerts.ts `leanOverNext`), only on a spec with `limits.leanMaxMap` (POH 4-22): net
   * seconds the manifold-pressure gauge has read above the limit with the mixture off full rich, 0 … `LEAN_DWELL_S`,
   * and the flag it latches. Without the limit the members are absent. */
  leanOverS?: number;
  leanOver?: boolean;
  /** The leaning cap the cylinders' work follows this step (`leanCapAt`; undefined: none). Set by `step` for a spec
   * with `calibration.leanGainMax` only. */
  leanCap?: LeanCap;
}

export const defaultControls = (): Controls => ({
  throttle: 0,
  mixture: 0,
  prop: 1,
  mags: "OFF",
  boost: false,
  altAir: false,
  carbHeat: 0,
});

export const defaultEnvironment = (): Environment => ({ altFt: 0, isaDevC: 0, tasKt: 0, oilQt: 7, humidity: 0 });

export const noFailures = (spec: EngineSpec): Failures => ({
  magL: false,
  magR: false,
  plugs: spec.geometry.cylinders.map(() => [false, false]),
  nozzle: spec.geometry.cylinders.map(() => 0),
  fuelPump: false,
  filter: false,
  starter: false,
  starterStuck: false,
  intakeLeak: spec.geometry.cylinders.map(() => 0),
  ...(spec.turbo && {
    wastegateSeized: null,
    wastegateOil: false,
    oilLeak: false,
    inductionLeak: false,
    intercoolerLeak: [false, false],
    exhaustLeak: false,
    turboInternal: [false, false],
    controllerMisadjust: false,
    titProbe: [false, false],
  }),
});

/** A cold engine, stopped, soaked to the outside air. */
export function initialState(spec: EngineSpec, env: Environment = defaultEnvironment()): EngineState {
  const air = atmosphere(env.altFt, env.isaDevC);
  const f = cToF(air.t);
  return {
    t: 0,
    rpm: 0,
    crank: 0,
    map: air.p,
    air: 0,
    fuel: 0,
    meteredAir: 0,
    nozzlePsi: 0,
    fuelPsi: 0,
    hp: 0,
    pct: 0,
    torque: 0,
    gross: 0,
    frictionHp: 0,
    cyl: spec.geometry.cylinders.map(() => ({
      puddle: 0,
      fuel: 0,
      lambda: Infinity,
      plugs: 0,
      work: 0,
      hp: 0,
      egt: f,
      cht: f,
    })),
    oilT: f,
    oilP: 0,
    coolerBtu: 0,
    coolerValve: 0,
    beta: spec.propeller.fineDeg,
    propInteg: 0,
    starterEngaged: false,
    starterS: 0,
    running: false,
    rough: 0,
    govRpm: 0,
    governing: false,
    inletInHg: air.p,
    inletC: air.t,
    oatC: air.t,
    bowl: spec.fuelSystem.kind === "carburetor" ? spec.fuelSystem.bowlLb : 0,
    carbC: air.t,
    ice: 0,
    melt: 0,
    lastThrottle: 0,
    ...(spec.fuelSystem.kind === "carburetor" && { accelerator: { plunger: 0, squirt: 0 } }),
    deckInHg: air.p,
    gate: 1,
    bleed: 0,
    pActPsi: 0,
    turboRpm: [0, 0],
    compressorOutC: air.t,
    matC: air.t,
    turbineInletInHg: air.p,
    tit: [f, f],
    titOverS: 0,
    reliefOpen: false,
    altAirOpen: false,
    oilLossQt: 0,
    highBoostOn: false,
    ...(spec.limits.leanMaxMap && { leanOverS: 0, leanOver: false }),
  };
}

/** One stroke of the primer: fuel straight into each cylinder's intake port (carbureted engines, OM p. 1-3). */
export function prime(spec: EngineSpec, s: EngineState, strokes = 1) {
  if (spec.fuelSystem.kind !== "carburetor") return s;
  const lb = spec.fuelSystem.primeLb * strokes;
  s.cyl.forEach((cy) => (cy.puddle += lb));
  return s;
}

const ratedAirCache = new WeakMap<EngineSpec, number>();
/**
 * Air flow (lb/h) at rated power, best-power mixture, from the fuel the manual gives for it. The carburetor and the
 * servo injector meter against this; a Continental system meters against `fuel.ts`'s `ratedAirLbH` instead.
 */
export function ratedAirLbH(spec: EngineSpec) {
  if (spec.fuelSystem.kind === "continental")
    throw new Error(`${spec.id}: a Continental fuel system meters against fuel.ts's ratedAirLbH; call that one`);
  let v = ratedAirCache.get(spec);
  if (v === undefined) {
    v =
      chartFuelFlow(spec, spec.rating.rpm, spec.rating.hp, "bestPower") * AFR_STOICH * spec.calibration.lambdaBestPower;
    ratedAirCache.set(spec, v);
  }
  return v;
}

/** Oil viscosity relative to 180 °F (Andrade fit to a multigrade aviation oil: ~120 cSt at 40 °C, ~18 at 100 °C). */
export const viscosity = (oilF: number) => Math.exp(3691 * (1 / ((oilF - 32) / 1.8 + 273.15) - 1 / 355.37));

/**
 * Governor set speed for a propeller-control position. A governor with no pilot control (`propeller.control:
 * "fixed"`: SR22T POH 7-32, AMM 61-20 "factory-set to 2500 RPM") holds rated rpm whatever the control says.
 */
export const governedRpm = (spec: EngineSpec, prop: number) =>
  spec.propeller.control === "fixed-pitch"
    ? 0
    : spec.propeller.control === "fixed"
      ? spec.rating.rpm
      : spec.propeller.governorMinRpm +
        Math.max(0, Math.min(1, prop)) * (spec.rating.rpm - spec.propeller.governorMinRpm);

/**
 * Whether the HIGH BOOST/PRIME lockout lets the fuel pump run in high-speed mode (SR22T POH 7-41): manifold pressure
 * equal to or greater than `highBoost.mapInHg` and pressure altitude equal to or greater than `altFt`, or engine speed
 * below `belowRpm`. (Figure 7-8's note prints "greater than"; the 7-41 text, which says "equal to or greater than", is
 * used.) Otherwise the relay limits the pump to BOOST. False for a fuel system without HIGH BOOST.
 */
export function highBoostEnabled(spec: EngineSpec, s: EngineState, env: Environment) {
  const hb = spec.fuelSystem.kind === "continental" ? spec.fuelSystem.highBoost : undefined;
  if (!hb) return false;
  return (s.map >= hb.mapInHg && env.altFt >= hb.altFt) || s.rpm < hb.belowRpm;
}

/**
 * The magnetos a switch position connects, before failures and crank speed. At START with `ignition.startMags:
 * "retard"` (the default) only the retard magneto fires: the plain one is grounded during the start cycle (IOM System
 * Description p. 2). With `"both"` START "activates both magnetos" (SR22T POH 7-37), each held to top centre by its
 * impulse coupling (AMM 74-00 PDF 2604).
 */
export function startFiringMags(spec: EngineSpec, mags: MagSwitch): Side[] {
  if (mags === "BOTH") return ["L", "R"];
  if (mags === "START") return spec.ignition.startMags === "both" ? ["L", "R"] : [spec.ignition.retardMag];
  return mags === "OFF" ? [] : [mags];
}

/** Which plugs fire in each cylinder for a switch position and magneto failures. */
export function sparks(spec: EngineSpec, mags: MagSwitch, f: Failures, rpm: number) {
  const ign = spec.ignition;
  const live = startFiringMags(spec, mags);
  const on = (m: Side) => rpm >= ign.minStartRpm * 0.6 && !(m === "L" ? f.magL : f.magR) && live.includes(m);
  return spec.geometry.cylinders.map((c, i) => {
    const top = ign.topPlugMag[c.n],
      bottom: Side = top === "L" ? "R" : "L";
    return (on(top) && !f.plugs[i][0] ? 1 : 0) + (on(bottom) && !f.plugs[i][1] ? 1 : 0);
  });
}

/**
 * Advance the engine by `dt` seconds (any size: substeps keep the shaft dynamics stable). `thermal` speeds up the
 * temperatures only (head, exhaust, oil), so warm-up and cool-down can be watched without waiting.
 */
export function step(
  spec: EngineSpec,
  s: EngineState,
  c: Controls,
  env: Environment,
  f: Failures,
  dt: number,
  thermal = 1,
) {
  if (!(dt > 0) || !Number.isFinite(dt)) return s;
  return advanceEngine(
    spec,
    s,
    c,
    env,
    f,
    dt,
    thermal,
    ratedGrossHp(spec),
    spec.fuelSystem.kind === "continental" ? 0 : ratedAirLbH(spec),
  );
}

/**
 * The cap on the work a cylinder gains when leaned above the chart's full-rich manifold pressures
 * (`calibration.leanGainMax`): `leanGainMax` × its work at the full-rich λ, phased in with the full-rich basis
 * (performance.ts fullRichWeight). On a hot day the full-rich basis is a very rich λ, and leaning from it would
 * otherwise gain far more than a standard day's (tsio550k/SOURCES.md "Leaning above 30.5 in.Hg").
 */
export interface LeanCap {
  /** The most work a leaned cylinder does, as a fraction of best-power work. */
  work: number;
  /** How much of the work above `work` is taken off, 0 … 1 (fullRichWeight at the manifold pressure). */
  weight: number;
}

/** The leaning cap at the full-rich λ `lambdaFR` and manifold pressure `map` (inHg); undefined where none applies. */
export function leanCapAt(spec: EngineSpec, lambdaFR: number | undefined, map: number): LeanCap | undefined {
  const cal = spec.calibration;
  const weight = fullRichWeight(spec, map);
  return cal.leanGainMax !== undefined && lambdaFR !== undefined && weight > 0
    ? {
        work: cal.leanGainMax * mixturePower(lambdaFR, cal.lambdaBestPower, cal.peakEgtPower, cal.richMisfireLambda),
        weight,
      }
    : undefined;
}

/**
 * The fraction of best-power work a cylinder firing on both plugs does at `lambda` (mixture.ts mixturePower), with
 * the leaning cap: above `cap.work`, `cap.weight` of the excess is taken off.
 */
export function cylinderWork(spec: EngineSpec, lambda: number, cap?: LeanCap) {
  const cal = spec.calibration;
  const w = mixturePower(lambda, cal.lambdaBestPower, cal.peakEgtPower, cal.richMisfireLambda);
  return cap !== undefined && w > cap.work ? w - cap.weight * (w - cap.work) : w;
}

const ratedCache = new WeakMap<EngineSpec, number>();
/** Gross indicated hp at rated power, sea level standard: the reference for load-dependent temperatures. */
export function ratedGrossHp(spec: EngineSpec) {
  let v = ratedCache.get(spec);
  if (v === undefined) {
    const r = spec.rating.rpm;
    const ind = inductionCal(spec);
    // the installed full-throttle MAP where the spec gives one (a turbocharged engine), else the chart's at sea level;
    // best-power basis (no full-rich divisor), so full rich at rated reads a load of about 1
    const map = spec.rating.map ?? seaLevelLines(spec).find((l) => l.rpm === r)!.ftMap;
    v = grossIndicatedHp(spec, r, map, 0, 15, 29.92126 * 1.02, ind.ve);
    ratedCache.set(spec, v);
  }
  return v;
}

/** The cylinder that fires next and the phase of every cylinder, for drawing. */
export function phases(spec: EngineSpec, crank: number) {
  return spec.geometry.cylinders.map((cy) => phaseOf(spec, cy.n, crank));
}
