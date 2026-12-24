/**
 * Simulation model: discrete state, the electrical solver and derived logic.
 * Everything here is pure so it can run in the store, in useFrame, or in tests.
 */
import type { CasLevel } from "../types";
import { CRUISE_ALT, ambientInHg, cruiseFlight, enginePower, throttleMap } from "./flight";
import {
  ELECTRICAL_FACTS,
  BREAKERS,
  breakerPowered,
  loadPowered,
  distributionBranches,
  type BusId,
} from "./electrical-installation";
export { BUSES } from "./electrical-installation";
export type { BusId } from "./electrical-installation";

export type Key = "OFF" | "R" | "L" | "BOTH" | "START";
export type FuelSel = "L" | "R" | "OFF";
export type Vent = "P" | "PF" | "PFW" | "W";
export type CabinSwitch = "OFF" | "ON" | "AUTO";

export interface Sim {
  eng: {
    running: boolean;
    key: Key;
    lever: number;
    mix: number;
    altAir: boolean;
    filterBlocked: boolean;
    /** First start of the day: needs priming (POH 4-10). Any start warms the engine. */
    cold: boolean;
  };
  elec: {
    bat1: boolean;
    bat2: boolean;
    alt1: boolean;
    alt2: boolean;
    avionics: boolean;
    fail: { alt1: boolean; alt2: boolean; bat1: boolean };
    tBat: number;
  };
  /** Pulled circuit breakers keyed by breaker label. */
  cb: Record<string, boolean>;
  fuel: { sel: FuelSel; boost: boolean; qL: number; qR: number };
  flaps: { cmd: 0 | 50 | 100 };
  ctrl: { pitch: number; roll: number; yaw: number };
  gear: { diff: number; park: boolean };
  /** fan: -1 OFF, 0 ram air, 1–3 blower */
  env: { fan: number; temp: number; vent: Vent; ac: boolean; recirc: boolean };
  pitot: { heat: boolean; oat: number; heaterFail: boolean; alt: boolean };
  /** `aoa`: angle of attack the pilot is holding on the Pitot panel, or null to fly by the yoke. */
  stall: { aoa: number | null; fault: boolean };
  /** Cabin switch + door state, and the bolster exterior light switches. */
  lights: {
    cabin: CabinSwitch;
    door: boolean;
    doorR: boolean;
    unlocked: boolean;
    bag: boolean;
    nav: boolean;
    strobe: boolean;
    land: boolean;
    ice: boolean;
  };
  avx: { backup: boolean; pfdFail: boolean; dualAdahrs: boolean; ahrs1Fail: boolean; ahrs2Fail: boolean };
  /** Alert conditions the flight state sets (step.ts): the stall switch has operated; flaps out too fast for 5 s. */
  ann: { stall: boolean; flapsOverspeed: boolean };
  /** CAPS deployment active (time itself lives in `live`). */
  capsOn: boolean;
}

export const initialSim: Sim = {
  eng: { running: true, key: "BOTH", lever: 0.72, mix: 0.85, altAir: false, filterBlocked: false, cold: false },
  elec: {
    bat1: true,
    bat2: true,
    alt1: true,
    alt2: true,
    avionics: true,
    fail: { alt1: false, alt2: false, bat1: false },
    tBat: 0,
  },
  cb: {},
  fuel: { sel: "L", boost: false, qL: 24, qR: 22 },
  flaps: { cmd: 0 },
  ctrl: { pitch: 0, roll: 0, yaw: 0 },
  gear: { diff: 0, park: false },
  env: { fan: 1, temp: 0.35, vent: "PF", ac: false, recirc: false },
  pitot: { heat: true, oat: 8, heaterFail: false, alt: false },
  stall: { aoa: null, fault: false },
  lights: {
    cabin: "AUTO",
    door: false,
    doorR: false,
    unlocked: false,
    bag: false,
    nav: true,
    strobe: true,
    land: false,
    ice: false,
  },
  avx: { backup: false, pfdFail: false, dualAdahrs: true, ahrs1Fail: false, ahrs2Fail: false },
  ann: { stall: false, flapsOverspeed: false },
  capsOn: false,
};

/** Seconds after the handle is pulled at which the canopy begins to fill (POH 7-99). */
export const CANOPY_T = 2;

/** Fast-changing values advanced every frame; kept out of React state on purpose. */
export const initialLive = () => ({
  /** Airspeed, altitude, attitude and heading (flight.ts). */
  fs: cruiseFlight({
    pct: powerNow(initialSim, 2500, CRUISE_ALT).pct,
    oat: initialSim.pitot.oat,
    flap: 0,
  }),
  /** Seconds beyond the flap alert speed, and fuel burned (gal) not yet taken from the tank. */
  flapsOverT: 0,
  burn: 0,
  rpm: 2500,
  flapAng: 0,
  capsT: -1,
  capsPlaying: false,
  startTimer: 0,
  crankT: 0,
  /** Seconds of priming fuel flow delivered since the engine last ran. */
  prime: 0,
  /** Seconds the engine will still run on its starting charge with the mixture in CUTOFF. */
  startCharge: 0,
  starve: 0,
});

/** BAT 2 alone keeps the PFD going "approximately 30 minutes" (POH 3-13). */
const BAT2_LIFE = 30;

export interface Elec extends Record<BusId, number> {
  alt1: boolean;
  alt2: boolean;
  bat1ok: boolean;
  bat2ok: boolean;
  bat1Dead: boolean;
  bat2Dead: boolean;
  bat1Charging: boolean;
  bat2Charging: boolean;
  bat2Supplying: boolean;
  a1: number;
  a2: number;
  b1: number;
  pfd: boolean;
  mfd: boolean;
  stby: boolean;
  /** Optional second GSU 75 has a separate supply; neither unit powers the independent MD302 (POH 7-72, 7-76). */
  ahrs1: boolean;
  ahrs2: boolean;
  flapsPwr: boolean;
  pitotPwr: boolean;
  stallPwr: boolean;
  boostPwr: boolean;
  starterPwr: boolean;
  pitchTrim: boolean;
  rollTrim: boolean;
  navPwr: boolean;
  strobePwr: boolean;
  landPwr: boolean;
  icePwr: boolean;
  eisPwr: boolean;
  convPwr: boolean;
  /** Display cooling fans: AVIONICS FAN 1 cools the MFD, AVIONICS FAN 2 the PFD (POH 3A-15). */
  fan1: boolean;
  fan2: boolean;
}

/**
 * Electrical solver (POH 7-49 – 7-53, Figure 7-10 Electrical System Schematic).
 * Diode-ORed distribution buses in the MCU; CB-panel buses hang off them. Pulled breakers
 * remove individual loads. BAT 2 alone lasts approximately 30 min (POH 3-13). The POH gives no time for BAT 1, so that
 * uses the Costanzo training deck's rule of thumb: ALT 1 fail → BAT 1 carries MDB 1 ~30 min; dual ALT fail → ~15 min.
 * BAT 2's time counts from when BAT 1 stops carrying the load. The solver sees only the present switch positions, so
 * BAT 1 OFF or failed means it never carried the load.
 * Nothing here latches, so the previous solution (`prev`, as every airplane's solver takes it) is not used.
 */
export function solve(s: Sim, _prev?: Elec): Elec {
  const e = s.elec,
    run = s.eng.running,
    t = e.tBat;
  const cb = (name: string) => !s.cb[name];
  const alt1 = run && e.alt1 && !e.fail.alt1 && e.bat1 && cb("ALT 1"); // ALT 1 field needs BAT 1 on
  const alt2 = run && e.alt2 && !e.fail.alt2 && (e.bat1 || e.bat2) && cb("ALT 2"); // ALT 2 field from ESS BUS 2
  const bat1Life = alt2 ? 30 : 15;
  // time on batteries counts whether or not the engine turns (stopping it must not bring a flat battery back)
  const bat1Dead = e.fail.bat1 || (!alt1 && t >= bat1Life);
  const bat2From = e.bat1 && !e.fail.bat1 ? bat1Life : 0;
  const bat2Dead = !alt1 && !alt2 && t >= bat2From + BAT2_LIFE;
  const bat1ok = e.bat1 && !bat1Dead;
  const bat2ok = e.bat2 && !bat2Dead && cb("BAT 2");
  const D = 0.7; // diode drop
  const mdb1 = Math.max(alt1 ? ELECTRICAL_FACTS.alt1Voltage.value : 0, bat1ok ? 24.3 : 0);
  const mdb2 = Math.max(alt2 ? ELECTRICAL_FACTS.alt2Voltage.value : 0, mdb1 ? mdb1 - D : 0); // MDB1 → MDB2 only
  // Ess Dist Bus: diode-fed from MDB 1, from BAT 1 ahead of its 125 A fuse (the same voltage as MDB 1 here) and from MDB 2.
  // ESS BUS 2 hangs straight off it; ESS BUS 1 through the ESSENTIAL POWER breaker, and BAT 2 joins ESS BUS 1 through the
  // BAT 2 breaker, so with the alternators and BAT 1 gone BAT 2 feeds the Ess Dist Bus and ESS BUS 2 back through
  // ESSENTIAL POWER (POH 7-52, Fig 7-10)
  const bat2v = bat2ok ? 24.2 : 0,
    essPwr = cb("ESSENTIAL POWER");
  const edbIn = Math.max(mdb1, mdb2) ? Math.max(mdb1, mdb2) - D : 0;
  const edb = Math.max(edbIn, essPwr ? bat2v : 0);
  const ess1 = Math.max(essPwr ? edb : 0, bat2v),
    ess2 = edb;
  const r = (v: number) => Math.round(v * 10) / 10;
  const buses: Record<BusId, number> = {
    mdb1: r(mdb1),
    mdb2: r(mdb2),
    edb: r(edb),
    ess1: r(ess1),
    ess2: r(ess2),
    ...distributionBranches({ mdb1: r(mdb1), mdb2: r(mdb2) }),
    avx: 0,
    // BAT 1 ahead of its relay (Fig 7-10): the charging voltage while ALT 1 charges it through the closed relay
    conv: bat1Dead ? 0 : alt1 && bat1ok ? r(mdb1) : 24.4,
  };
  buses.avx = e.avionics && breakerPowered("avionics", buses, s.cb) ? buses[BREAKERS.avionics.bus] : 0;
  const powered = (load: Parameters<typeof loadPowered>[0]) => loadPowered(load, buses, s.cb, s.avx);
  return {
    ...buses,
    alt1,
    alt2,
    bat1ok,
    bat2ok,
    bat1Dead,
    bat2Dead,
    bat1Charging: bat1ok && mdb1 > 26,
    // BAT 2 is charged from ESS BUS 1 (POH 7-49)
    bat2Charging: bat2ok && ess1 > 26,
    bat2Supplying: bat2ok && ess1 < 26,
    // illustrative currents (normal readout from the training deck: ALT1 +23, ALT2 +13, BAT1 +1)
    a1: alt1 ? (alt2 ? 23 : 36) : 0,
    a2: alt2 ? (alt1 ? 13 : 22) : 0,
    b1: !bat1ok ? 0 : alt1 ? 1 : alt2 ? -14 : -36,
    pfd: !s.avx.pfdFail && powered("pfd"),
    mfd: powered("mfd"),
    stby: powered("standby"),
    ahrs1: powered("adahrs1") && !s.avx.ahrs1Fail,
    ahrs2: powered("adahrs2") && !s.avx.ahrs2Fail,
    flapsPwr: powered("flaps"),
    pitotPwr: powered("pitot"),
    stallPwr: powered("stall"),
    boostPwr: powered("boost"),
    starterPwr: powered("starter") && bat1ok,
    pitchTrim: powered("pitchTrim"),
    rollTrim: powered("rollTrim"),
    navPwr: powered("nav"),
    strobePwr: powered("strobe"),
    // landing light: Main Dist Bus 1 (POH 7-51), breaker on MAIN BUS 3; ice lights on MAIN BUS 1 (Figs 7-10, 7-11)
    landPwr: powered("landing"),
    icePwr: powered("ice"),
    eisPwr: powered("eis"),
    convPwr: powered("convenience"),
    fan1: powered("fan1"),
    fan2: powered("fan2"),
  };
}

export const fuelAvail = (s: Sim) => s.fuel.sel !== "OFF" && (s.fuel.sel === "L" ? s.fuel.qL : s.fuel.qR) > 0.05;
/** Pilot-operated alternate induction air bypasses a blocked paper filter (POH 7-34, 7-39). */
export const inductionAvailable = (s: Sim) => !s.eng.filterBlocked || s.eng.altAir;
/** Manifold pressure (inHg) at a pressure altitude; ambient with the engine stopped. The ALT AIR loss is illustrative. */
export const mapInHg = (s: Sim, rpm: number, alt = CRUISE_ALT) =>
  +(rpm < 200 ? ambientInHg(alt) : throttleMap(s.eng.lever, alt) - (s.eng.altAir ? 0.6 : 0)).toFixed(1);
/** Percent power and fuel flow (flight.ts) from the engine controls, RPM, altitude and outside air temperature. */
export const powerNow = (s: Sim, rpm: number, alt: number) =>
  enginePower(s.eng, mapInHg(s, rpm, alt), rpm, alt, s.pitot.oat);
export const live = initialLive();

/** Seconds of stable fuel flow that prime a cold engine: the low end of the POH's 3–5 (4-11). */
export const PRIME_SECONDS = 3;
/** Fuel to start on: a warm engine needs no priming; an under-primed cold one will not fire (POH 4-10). */
export const readyToFire = (s: Sim, prime: number) => !s.eng.cold || prime >= PRIME_SECONDS;

/** RPM the governor is set to: 2,500 through cruise, rising to 2,700 at full power (POH 7-34). */
export const governorTarget = (lever: number) => (lever < 0.93 ? 2500 : 2500 + ((lever - 0.93) / 0.07) * 200);
/** Below this lever position the engine cannot reach the governed RPM. */
export const GOVERNING_LEVER = 0.14;
const LOW_PITCH = 14;
/**
 * Illustrative blade angle (deg) at a fixed airspeed. On the low-pitch stop when stopped or below governing RPM; then more
 * power at a constant RPM needs more pitch; then a higher governor setting lowers the pitch to let RPM rise (POH 7-40).
 */
export const bladeAngle = (s: Sim) => {
  const { lever, running } = s.eng;
  if (!running || lever <= GOVERNING_LEVER) return LOW_PITCH;
  const governed = Math.min(lever, 0.93);
  return (
    LOW_PITCH + ((governed - GOVERNING_LEVER) / (0.93 - GOVERNING_LEVER)) * 18 - (governorTarget(lever) - 2500) / 80
  );
};

export function cabinLit(s: Sim, E: Elec) {
  const L = s.lights,
    off = { dome: false, foot: false, step: false, bag: false };
  if (!E.convPwr || L.cabin === "OFF") return off;
  const trig = L.door || L.doorR || L.unlocked;
  if (L.cabin === "ON") return { dome: true, foot: true, step: trig, bag: L.bag };
  return { dome: trig, foot: trig, step: trig, bag: L.bag };
}

/** Exterior lights actually lit: bolster switch AND breaker/bus power. */
export function extLit(s: Sim, E: Elec) {
  const L = s.lights;
  return { nav: L.nav && E.navPwr, strobe: L.strobe && E.strobePwr, land: L.land && E.landPwr, ice: L.ice && E.icePwr };
}

export type { CasLevel };
/**
 * Crew Alerting System messages, named as in POH Sections 3 and 3A (and the Pilot's Guide CAS lists), for the conditions the
 * model simulates. Fuel: FUEL LOW LEFT / RIGHT below 1 gal in that tank (3-24); FUEL LOW TOTAL warning below 7 gal (3-25),
 * caution at 10 gal or less (3A-10); FUEL IMBALANCE warning / caution / advisory above 9.5 / 7.5 / 5.5 gal (3-25, 3A-10, 3A-11).
 * An alternator failure gives ALT n plus the bus caution (3A-13); AVIONICS OFF when the AVIONICS switch is off (3A-14); PFD FAN
 * FAIL / MFD FAN FAIL when a displayed screen's cooling fan (AVIONICS FAN 2 / FAN 1) has no power (3A-15). BATT 1 (battery 1
 * discharging while ALT 1 works, an MCU fault, 3A-12) has no counterpart in the model, so it isn't raised.
 */
export function casMessages(s: Sim, E: Elec): [CasLevel, string][] {
  const m: [CasLevel, string][] = [],
    f = s.fuel,
    tot = f.qL + f.qR,
    imb = Math.abs(f.qL - f.qR);
  const imbalance: CasLevel | null = imb > 9.5 ? "w" : imb > 7.5 ? "c" : imb > 5.5 ? "a" : null;
  if (s.ann.stall && !s.stall.fault && E.stallPwr) m.push(["w", "STALL"]);
  if (E.ess1 < 24.5) m.push(["w", "ESS BUS"]);
  if (f.qL < 1) m.push(["w", "FUEL LOW LEFT"]);
  if (f.qR < 1) m.push(["w", "FUEL LOW RIGHT"]);
  if (tot < 7) m.push(["w", "FUEL LOW TOTAL"]);
  if (E.mdb1 < 24.5) m.push(["c", "M BUS 1"]);
  if (E.mdb2 < 24.5) m.push(["c", "M BUS 2"]);
  if (s.eng.running && !E.alt1) m.push(["c", "ALT 1"]);
  if (s.eng.running && !E.alt2) m.push(["c", "ALT 2"]);
  if (tot >= 7 && tot <= 10) m.push(["c", "FUEL LOW TOTAL"]);
  if (imbalance) m.push([imbalance, "FUEL IMBALANCE"]);
  if (s.pitot.heat && (s.pitot.heaterFail || !E.pitotPwr)) m.push(["c", "PITOT HEAT FAIL"]);
  if (!s.pitot.heat && s.pitot.oat < 5) m.push(["c", "PITOT HEAT REQD"]);
  if (s.stall.fault) m.push(["c", "STALL WARN FAIL"]);
  if (s.ann.flapsOverspeed) m.push(["c", "FLAPS OVERSPEED"]); // 3A-19
  if (s.gear.park) m.push(["c", "PARK BRAKE"]);
  if (!s.elec.avionics) m.push(["c", "AVIONICS OFF"]); // 3A-14
  if (E.pfd && !E.fan2) m.push(["a", "PFD FAN FAIL"]); // 3A-15
  if (E.mfd && !E.fan1) m.push(["a", "MFD FAN FAIL"]);
  return m;
}
