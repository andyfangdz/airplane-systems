/**
 * SR20 flight picture: a small point-mass performance model, so airspeed, altitude, power, fuel flow and flaps agree with
 * each other on the displays. A teaching visual, not a flight model. Pure: `step.ts` keeps the state in `live.fs` and
 * `displays.ts` draws it.
 *
 * The coefficients are least-squares fits to the POH 11934-005 Section 5 tables at 2,600 lb (all three temperature columns):
 * - power: the cruise table (5-32, 5-33), within 1.5% power;
 * - drag and propeller efficiency: the cruise table (within about 3.5 KTAS) and the enroute rate of climb (5-29, within
 *   about 120 fpm);
 * - full flaps: the balked landing rate of climb (5-38);
 * - engine stopped: 9:1 at 92 KIAS, propeller windmilling (3-16).
 * Dynamics, angle of attack and the effect of over-leaning are illustrative. The outside air temperature is whatever the
 * Pitot panel sets, at any altitude. No wind; the ground is at sea level.
 */
import { initFlight, stepFlight, type FlightCmd, type FlightCfg, type FlightState } from "@/lib/avionics/flight";
import { clamp, lerp } from "@/lib/math";

/** Weight (lb) of the POH 5-32 cruise table; the model flies at it throughout. */
export const WEIGHT = 2600;
const RATED_HP = 215; // POH 2-6
/** Knots × pounds per horsepower, and feet per second in a knot. */
const KT_LB_HP = 325.66,
  FPS = 1.68781,
  G = 32.174;

/* ---------- atmosphere ---------- */
export const isaTemp = (alt: number) => 15 - 1.9812 * (alt / 1000);
const pressureRatio = (alt: number) => (1 - 6.8756e-6 * alt) ** 5.2559;
/** Ambient pressure (inHg) at a pressure altitude. */
export const ambientInHg = (alt: number) => 29.92 * pressureRatio(alt);
const densityRatio = (alt: number, oat: number) => (pressureRatio(alt) * 288.15) / (oat + 273.15);

/* ---------- engine ---------- */
/** Manifold pressure (inHg) at full throttle: 97.4% of ambient at every altitude in the cruise table (5-32, 5-33). */
export const fullThrottleMap = (alt: number) => 0.974 * ambientInHg(alt);
const IDLE_MAP = 11.5; // illustrative
/** Manifold pressure for a power lever position: most of the rise comes early in the throttle's travel (illustrative curve). */
export const throttleMap = (lever: number, alt: number) =>
  IDLE_MAP + (fullThrottleMap(alt) - IDLE_MAP) * (1 - (1 - lever) ** 2);

/** Percent power the airflow supports, mixture aside: fit to the cruise table (5-32, 5-33). */
export const airflowPower = (map: number, rpm: number, alt: number, oat: number) =>
  clamp(
    (4.1 * map + 0.975 * (alt / 1000) - 31.08) *
      (rpm / 2500) ** 1.213 *
      Math.sqrt((isaTemp(alt) + 273.15) / (oat + 273.15)),
    0,
    100,
  );

/** Maximum Power Fuel Flow table (POH 4-15): the full-throttle target, shown as the top of the fuel-flow green arc. */
const MAX_POWER_FF: [number, number][] = [
  [0, 20],
  [4000, 18],
  [8000, 16],
  [12000, 15],
  [16000, 13],
];
/** Linear interpolation in a table of ascending [x, y], held at both ends. */
export function interp(table: readonly (readonly [number, number])[], x: number) {
  const i = clamp(
    table.findIndex(([a]) => a >= x),
    -1,
    table.length - 1,
  );
  if (i === 0) return table[0][1];
  if (i < 0) return table[table.length - 1][1];
  const [x0, y0] = table[i - 1],
    [x1, y1] = table[i];
  return lerp(y0, y1, (x - x0) / (x1 - x0));
}
export const greenArcTop = (alt: number) => interp(MAX_POWER_FF, alt);

/** The mixture lever at or below this is CUTOFF: no fuel. */
export const CUTOFF = 0.05;
/**
 * Fuel flow (GPH). Full rich meters the POH 4-15 target at full throttle, and progressively more than that above 5,000 ft,
 * where full rich is "excessively rich" (4-15; the amount is illustrative). It falls with airflow to an illustrative idle flow, and leaning takes it down
 * to 40% of full rich just above CUTOFF (illustrative).
 */
export function fuelFlow(airPct: number, mix: number, alt: number) {
  if (mix <= CUTOFF) return 0;
  const perPct = 0.2 + 0.003125 * (alt / 1000),
    excess = 1 + Math.max(0, alt - 5000) * 0.00002;
  return perPct * excess * Math.max(airPct, 10) * (0.4 + 0.6 * mix);
}
/**
 * Share of the airflow's power left at a fuel flow. The cruise table's fuel flows run from about 0.165 GPH per percent power at
 * best economy to 0.18 at best power with no step in power between them; leaner than that the power falls away (illustrative).
 */
export function mixturePower(ff: number, airPct: number) {
  if (airPct <= 0 || ff <= 0) return 0;
  const lean = Math.max(0, 0.165 - ff / airPct) / 0.07;
  return clamp(1 - lean * lean, 0, 1);
}

/** Percent power and fuel flow for the engine controls at an altitude. Both are zero with the engine stopped. */
export function enginePower(
  eng: { running: boolean; mix: number },
  map: number,
  rpm: number,
  alt: number,
  oat: number,
): { pct: number; ff: number } {
  if (!eng.running || rpm < 200) return { pct: 0, ff: 0 };
  const air = airflowPower(map, rpm, alt, oat),
    ff = fuelFlow(air, eng.mix, alt);
  return { pct: air * mixturePower(ff, air), ff };
}

/* ---------- airspeed ---------- */
/** Airspeed calibration, normal static source (POH 5-11): KIAS → KCAS with the flaps up, at 50% and at 100%. */
const CAL: Record<0 | 50 | 100, [number, number][]> = {
  0: [
    [60, 57],
    [70, 68],
    [80, 79],
    [90, 89],
    [100, 100],
    [110, 111],
    [120, 121],
    [130, 132],
    [140, 142],
    [150, 152],
    [160, 163],
    [170, 173],
    [180, 183],
    [190, 193],
    [200, 203],
  ],
  50: [
    [60, 56],
    [70, 68],
    [80, 80],
    [90, 91],
    [100, 101],
    [110, 111],
    [120, 121],
    [130, 131],
    [140, 140],
    [150, 149],
  ],
  100: [
    [60, 57],
    [70, 70],
    [80, 80],
    [90, 89],
    [100, 99],
    [110, 111],
  ],
};
/** Position correction (kt) at a KIAS and flap fraction 0–1; the end values hold outside the table. */
function correction(kias: number, flap: number) {
  const at = (f: 0 | 50 | 100) => {
    const t = CAL[f],
      v = clamp(kias, t[0][0], t[t.length - 1][0]);
    return interp(t, v) - v;
  };
  return flap < 0.5 ? lerp(at(0), at(50), flap * 2) : lerp(at(50), at(100), flap * 2 - 1);
}
export const toKcas = (kias: number, flap: number) => kias + correction(kias, flap);
/** KTAS from KIAS (compressibility ignored). */
export const tasFrom = (kias: number, alt: number, oat: number, flap: number) =>
  Math.max(0, toKcas(kias, flap)) / Math.sqrt(densityRatio(alt, oat));

/** Stall speeds, KIAS, 3,150 lb, most forward CG, idle, wings level, by flap fraction (POH 5-17). */
const STALL: [number, number][] = [
  [0, 71],
  [0.5, 67],
  [1, 62],
];
/** Stall speed (KIAS) at the model's weight: the POH 3,150 lb value scaled by √weight, and by √load factor in a bank. */
export const stallKias = (flap: number, bank = 0) =>
  interp(STALL, flap) * Math.sqrt(WEIGHT / 3150 / Math.cos((bank * Math.PI) / 180));

/** Angle of attack (deg) at which the stall warning operates, about 5 knots before the stall (POH 7-69). Illustrative angle. */
export const STALL_WARN_AOA = 14;
const ZERO_LIFT = 2; // deg below the reference line, illustrative
const warnKias = (flap: number, bank: number) => stallKias(flap, bank) + 5;
export const aoaAt = (kias: number, flap: number, bank = 0) =>
  (STALL_WARN_AOA + ZERO_LIFT) * (warnKias(flap, bank) / Math.max(kias, 20)) ** 2 - ZERO_LIFT;
/** Angle of attack the airplane is flying at; 0 on the ground. */
export const flownAoa = (live: { fs: FlightState; flapAng: number }) =>
  live.fs.onGround ? 0 : aoaAt(live.fs.ias, live.flapAng / 32, live.fs.roll);
/** Airspeed (KIAS) that needs this angle of attack; not below the stall. */
export const kiasForAoa = (aoa: number, flap: number, bank = 0) =>
  Math.max(
    stallKias(flap, bank),
    warnKias(flap, bank) * Math.sqrt((STALL_WARN_AOA + ZERO_LIFT) / Math.max(aoa + ZERO_LIFT, 1)),
  );

/**
 * Slowest speed (KIAS) the hands-off airplane is allowed to slow to: best glide at 2,600 lb with the flaps up (92, POH 3-16), then the
 * normal approach speeds at 50% and 100% flaps (84 and 78, POH 4-3).
 */
const HOLD: [number, number][] = [
  [0, 92],
  [0.5, 84],
  [1, 78],
];
export const holdKias = (flap: number) => interp(HOLD, flap);

/* ---------- performance ---------- */
/** Drag = a·KCAS² + b/KCAS² (lb). Under power, from the cruise and climb tables; stopped, 9:1 at 92 KIAS (POH 3-16). */
const POWERED = [0.011152, 555805],
  STOPPED = [WEIGHT / 18 / 92 ** 2, (WEIGHT / 18) * 92 ** 2];
/** Extra parasite drag with full flaps, as a multiple of the clean airplane's; proportional in between. */
const FLAP_DRAG = 1.133;

/** What the airplane is doing that sets its performance. `flap` is the extension 0–1. */
export interface Conditions {
  pct: number;
  alt: number;
  oat: number;
  flap: number;
  bank?: number;
}
/** Rate of climb (fpm) available at a steady airspeed: negative when power can't hold level flight there. */
export function climbRate(kias: number, c: Conditions) {
  const root = Math.sqrt(densityRatio(c.alt, c.oat)),
    kcas = toKcas(kias, c.flap),
    tas = kcas / root,
    n = 1 / Math.cos(((c.bank ?? 0) * Math.PI) / 180),
    still = clamp(1 - c.pct / 15, 0, 1), // an idling propeller drags much like a windmilling one
    a = lerp(POWERED[0], STOPPED[0], still) * (1 + FLAP_DRAG * c.flap),
    b = lerp(POWERED[1], STOPPED[1], still) * n * n,
    needed = ((a * kcas ** 2 + b / kcas ** 2) * tas) / KT_LB_HP,
    efficiency = 0.7116 - 0.07 * (Math.max(0, 192.8 - tas) / 100) ** 2;
  return ((efficiency * RATED_HP * (c.pct / 100) - needed) * 33000) / WEIGHT;
}
/** Level-flight airspeed (KIAS) at a power setting; null when it is too low to stay level above the hands-off speed. */
export function levelKias(c: Conditions): number | null {
  let lo = holdKias(c.flap),
    hi = 260;
  if (climbRate(lo, c) < 0) return null;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (climbRate(mid, c) > 0) lo = mid;
    else hi = mid;
  }
  return lo;
}

/* ---------- flying it ---------- */
const CFG: FlightCfg = { v0: 0, vp: 0, fpmPerKt: 1, vMin: 0, maxBank: 30, rollRate: 8, tauVs: 1.5, tauIas: 1 };
/** Descent rate under the canopy (fpm): "expected to be less than 1700 feet per minute" (POH 7-99), so this is the upper figure. */
export const CANOPY_VS = -1700;

/** Pilot's inputs. `aoa` flies that angle of attack; otherwise the yoke sets the climb angle, and centred it holds level. */
export interface PilotInputs {
  pitch: number;
  roll: number;
  aoa: number | null;
}

/** Vertical speed (fpm) that brings the airspeed to `target` at no more than `rate` kt/s, given the climb rate available. */
const holdSpeed = (kias: number, target: number, tas: number, available: number, rate = 2) =>
  available - ((clamp((target - kias) / 5, -rate, rate) * FPS * (tas * FPS)) / G) * 60;

/**
 * Advance the flight state. Yoke centred, the airplane stays level at whatever speed the power gives; when power can't
 * hold the hands-off speed it descends at that speed instead (best glide with the engine stopped).
 */
export function stepSR20Flight(fs: FlightState, input: PilotInputs, c: Conditions, dt: number): FlightState {
  if (!(dt > 0)) return fs;
  if (fs.onGround) {
    // rolls to a stop (illustrative rate)
    const ias = Math.max(0, fs.ias - 8 * dt);
    return { ...stepFlight({ ...fs, ias }, { bank: 0 }, dt, CFG), oat: c.oat, pitch: 0 };
  }
  const bank = fs.roll,
    tas = tasFrom(fs.ias, fs.alt, c.oat, c.flap),
    available = climbRate(fs.ias, { ...c, alt: fs.alt, bank }),
    stall = stallKias(c.flap, bank);
  let vs: number;
  if (input.aoa != null) vs = holdSpeed(fs.ias, kiasForAoa(input.aoa, c.flap, bank), tas, available);
  else if (Math.abs(input.pitch) > 0.01) vs = tas * FPS * 60 * Math.sin((input.pitch * 10 * Math.PI) / 180);
  else vs = Math.min(0, holdSpeed(fs.ias, holdKias(c.flap), tas, available, 6));
  // at the stall the wing gives no more: it mushes down at that speed, whatever the yoke asks for
  if (fs.ias <= stall + 1) vs = Math.min(vs, holdSpeed(fs.ias, stall, tas, available));
  const cmd: FlightCmd = { bank: input.roll * CFG.maxBank, vs };
  const n = stepFlight(fs, cmd, dt, CFG);
  // energy: climb rate not used for climbing goes into speed
  n.iasDot = (((available - n.vs) / 60) * G) / (tas * FPS) / FPS;
  n.ias = Math.max(stall - 2, fs.ias + n.iasDot * dt);
  n.oat = c.oat;
  const gamma = (Math.asin(clamp(n.vs / (tas * FPS * 60), -1, 1)) * 180) / Math.PI;
  n.pitch = aoaAt(n.ias, c.flap, n.roll) + gamma;
  return n.alt > 0 ? n : { ...n, alt: 0, vs: 0, iasDot: 0, roll: 0, pitch: 0, onGround: true };
}

/** Under the canopy: descends wings level with no forward airspeed. The airspeed at deployment is kept for a reset. */
export function stepCanopy(fs: FlightState, dt: number): FlightState {
  if (fs.onGround) return fs;
  const vs = fs.vs + clamp((CANOPY_VS - fs.vs) / 2, -600, 600) * dt,
    alt = Math.max(0, fs.alt + (vs / 60) * dt);
  return {
    ...fs,
    t: fs.t + dt,
    alt,
    vs: alt > 0 ? vs : 0,
    iasDot: 0,
    roll: 0,
    pitch: 0,
    slip: 0,
    ...(alt > 0 ? {} : { onGround: true, ias: 0 }),
  };
}

/** Level cruise at 4,500 ft on a heading of 360°, trimmed for the given conditions. */
export function cruiseFlight(c: Omit<Conditions, "alt">): FlightState {
  const alt = CRUISE_ALT,
    ias = levelKias({ ...c, alt }) ?? holdKias(c.flap);
  return initFlight({ hdg: 360, hdgBug: 360, crs: 360, alt, selAlt: alt, ias, oat: c.oat, pitch: aoaAt(ias, c.flap) });
}
export const CRUISE_ALT = 4500;
/** Parked on the ground at sea level. */
export const rampFlight = (oat: number): FlightState =>
  initFlight({ hdg: 360, hdgBug: 360, crs: 360, alt: 0, selAlt: CRUISE_ALT, ias: 0, oat, pitch: 0, onGround: true });

/** FLAPS OVERSPEED condition: above 115 KIAS at 100%, or 155 at 50% (POH 3A-19). Posted after OVERSPEED_DELAY seconds. */
export const flapsOverspeed = (kias: number, flap: number) => kias > (flap > 0.97 ? 115 : flap > 0.47 ? 155 : Infinity);
export const OVERSPEED_DELAY = 5;
