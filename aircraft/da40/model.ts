/**
 * DA40 XLS simulation model: discrete state, the pure electrical solver, engine/fuel helpers and the
 * G1000 annunciations. Sources: DA 40 AFM Doc. 6.01.01-E Rev. 8 (§7), Garmin AFMS 190-00492-10 Rev. 7
 * (G1000 + GFC 700, DA 40) §2.5–2.6 and §3, AMM-E 190-00545-01 Fig. 2-3 (GFC 700 power distribution),
 * G1000 SMM 190-00303-03 Fig. 2-1 (breaker panel) and the Garmin GFC 700 electrical load analysis.
 */
import { initFlight, type FlightCfg, type FlightState } from "@/lib/avionics/flight";
import { GFC700_BASE, gfc700Init, type Gfc700Cfg, type Gfc700Fail } from "@/lib/avionics/gfc700";
import { clamp } from "@/lib/math";
import type { CasLevel } from "../types";
import { fuelPressureState } from "./limits";

/** Ignition key, in AFM order OFF – L – R – BOTH – START (AFM 7.9.1). */
export type Key = "OFF" | "L" | "R" | "BOTH" | "START";
export type FuelSel = "L" | "R" | "OFF";
/** Front canopy: closed and locked, latched in the "cooling gap" position (ground only), or open. */
export type CanopyPos = "CLOSED" | "GAP" | "OPEN";
/** Flap selector: 0 = UP (cruise), 1 = T/O, 2 = LDG. */
export type FlapSel = 0 | 1 | 2;
export const FLAP_ANGLES = [0, 20, 42] as const;

/** Cam at a detent, or between contacts. The integrator lands exactly on the selected stop. */
export function flapDetent(angle: number): FlapSel | null {
  const index = FLAP_ANGLES.findIndex((stop) => stop === angle);
  return index === -1 ? null : (index as FlapSel);
}

/** AFM 7-6: the contacts on either side of an intermediate position light together. */
export function flapLamp(angle: number, pos: FlapSel, powered: boolean) {
  if (!powered) return false;
  switch (pos) {
    case 0:
      return angle < FLAP_ANGLES[1];
    case 1:
      return angle > FLAP_ANGLES[0] && angle < FLAP_ANGLES[2];
    case 2:
      return angle > FLAP_ANGLES[1];
  }
}

/** Relative lamp brightness for the photographed XLS panel. The response is illustrative.
 * Flap indicator power comes from FLAPS. With the instrument lighting circuit unpowered
 * the indicators retain their daylight presentation. */
export const flapBrightness = (instrument: number, dimmerPowered: boolean) =>
  dimmerPowered ? 0.18 + 0.82 * clamp(instrument, 0, 1) : 1;

/** In the study, lowering the lever exposes the pin. A second action withdraws it. */
export function advanceRearRelease(doors: Sim["doors"]) {
  if (!doors.rearRelease) doors.rearRelease = "down";
  else if (doors.rearRelease === "down") {
    doors.rearRelease = "released";
    doors.rear = false;
  } else {
    delete doors.rearRelease;
    doors.rear = true;
  }
}

export interface Sim {
  /** On the ground (ramp) or airborne — drives the flight-state integrator and ram-air effects. */
  air: boolean;
  eng: {
    running: boolean;
    key: Key;
    /** Throttle, RPM lever and mixture 0..1 (IDLE/LOW RPM/LEAN … MAX PWR/HIGH RPM/RICH). */
    throttle: number;
    rpmLever: number;
    mix: number;
    altAir: boolean;
    /** fuelHi: the engine-driven pump's pressure regulation fails high (illustrative — the AFM has no FUEL PRES HI procedure). */
    fail: {
      governor: boolean;
      oilLeak: boolean;
      mechPump: boolean;
      starterStuck: boolean;
      fuelHi: boolean;
      magL: boolean;
      magR: boolean;
      intakeBlocked: boolean;
    };
  };
  elec: {
    /** Split master: BAT and ALT halves; AVIONIC MASTER; ESS. BUS; HORIZON EMERGENCY; external power plugged in. */
    bat: boolean;
    alt: boolean;
    avMaster: boolean;
    essBus: boolean;
    emerg: boolean;
    ext: boolean;
    fail: { alt: boolean; bat: boolean };
    /** Available main-battery capacity already used (Ah), and minutes drawn from the independent standby pack. */
    usedAh: number;
    emergencyMinutes: number;
  };
  /** Pulled circuit breakers, keyed by label. */
  cb: Record<string, boolean>;
  fuel: { sel: FuelSel; pump: boolean; qL: number; qR: number; flowSignalLost: boolean };
  flaps: { cmd: FlapSel; detent: FlapSel | null };
  /** Pilot stick and pedals −1..1 (pitch + = aft/nose up, roll + = right, yaw + = right pedal). */
  ctrl: { pitch: number; roll: number; yaw: number };
  /** Toe brakes −1 (left) … +1 (right) and the parking brake lever (down = set). */
  gear: { pantsOff?: boolean; diff: number; park: boolean; held: { L: number; R: number } };
  /** Cabin heat lever 0 (OFF) … 1 (ON); air distribution 0 (floor ▼) … 1 (canopy ▲); left canopy window open. */
  env: { heat: number; dist: number; window: boolean; extraVents: boolean };
  pitot: { heat: boolean; oat: number; heaterFail: boolean; thermalOpen: boolean; altStatic: boolean };
  /** Stall-warning demo: indicated airspeed and a blocked orifice. */
  stall: { ias: number; blocked: boolean };
  lights: { landing: boolean; taxi: boolean; position: boolean; strobe: boolean; instr: number; flood: number };
  doors: { canopy: CanopyPos; rear: boolean; rearRelease?: "down" | "released"; oilOpen?: boolean };
  /** DISPLAY BACKUP button OUT (reversionary), display and sensor failures. */
  avx: { backup: boolean; pfdFail: boolean; mfdFail: boolean; ahrsFail: boolean; adcFail: boolean };
}

export const initialSim: Sim = {
  air: true,
  eng: {
    running: true,
    key: "BOTH",
    throttle: 0.72,
    rpmLever: 0.667,
    mix: 0.82,
    altAir: false,
    fail: {
      governor: false,
      oilLeak: false,
      mechPump: false,
      starterStuck: false,
      fuelHi: false,
      magL: false,
      magR: false,
      intakeBlocked: false,
    },
  },
  elec: {
    bat: true,
    alt: true,
    avMaster: true,
    essBus: false,
    emerg: false,
    ext: false,
    fail: { alt: false, bat: false },
    usedAh: 0,
    emergencyMinutes: 0,
  },
  cb: {},
  fuel: { sel: "L", pump: false, qL: 21, qR: 20, flowSignalLost: false },
  flaps: { cmd: 0, detent: 0 },
  ctrl: { pitch: 0, roll: 0, yaw: 0 },
  gear: { diff: 0, park: false, held: { L: 0, R: 0 } },
  env: { heat: 0.4, dist: 0.3, window: false, extraVents: true },
  pitot: { heat: true, oat: 6, heaterFail: false, thermalOpen: false, altStatic: false },
  stall: { ias: 90, blocked: false },
  lights: { landing: false, taxi: false, position: true, strobe: true, instr: 0, flood: 0 },
  doors: { canopy: "CLOSED", rear: true },
  avx: { backup: false, pfdFail: false, mfdFail: false, ahrsFail: false, adcFail: false },
};

/** Flight-state model tuned for the DA40: ~120 KIAS at 73 % power, ~145 at full power, Vy climb ≈ 900 fpm. */
export const DA40_FLIGHT: FlightCfg = {
  v0: 52,
  vp: 93,
  fpmPerKt: 12,
  vMin: 50,
  maxBank: 30,
  rollRate: 8,
  tauVs: 1.6,
  tauIas: 7,
};

/**
 * GFC 700 configuration (G1000/GFC 700 AFMS 190-00492-10): mode keys on the MFD bezel only and no BC key — NAV on a localizer
 * annunciates LOC until the course pointer is at least 105° from the heading, then BC (AFMS p. 52 back-course note; CRG
 * 190-00324-07 p. 6-19 agrees). The stand-alone GFC 700 AFMS 190-00492-00 in the same AFM gives 115° for the same note; the
 * model follows the G1000/GFC 700 AFMS used throughout. No yaw damper; AP DISC, CWS and AP TRIM on the stick, GA on the
 * throttle; engage 70–165 KIAS (AFMS p. 16), MAXSPD above 165. FLC solves with the DA40 flight model.
 */
export const AFCS_CFG: Gfc700Cfg = { ...GFC700_BASE, bcKey: false, bcAngle: 105, vmo: 165, flight: DA40_FLIGHT };
/** Elevator trim (−1 nose down … +1 nose up) that holds ~119 KIAS level with the stick centred (tick.ts trimPitch). */
export const CRUISE_TRIM = 0.27;
/** Trim wheel on its T/O mark (AFM 7-8). The mark's position on the wheel isn't given: modelled slightly nose up. */
export const TO_TRIM = 0.1;

export const cruiseFlight = (): FlightState =>
  initFlight({ hdg: 40, hdgBug: 40, crs: 40, alt: 4500, selAlt: 4500, ias: 119, power: 0.72, oat: 6, baro: 30.02 });
/** On the ramp: wings and fuselage about level on the wheels (the integrator does not move pitch on the ground). */
export const groundFlight = (): FlightState =>
  initFlight({
    hdg: 10,
    hdgBug: 10,
    crs: 10,
    alt: 190,
    selAlt: 3000,
    ias: 0,
    power: 0,
    vs: 0,
    pitch: 0,
    oat: 6,
    onGround: true,
    baro: 30.02,
  });

/** Fast-changing values advanced every frame (kept out of React state). */
export const initialLive = () => ({
  rpm: 2400,
  map: 23.5,
  ff: 9.4,
  fuelP: 27,
  oilP: 78,
  oilT: 188,
  cht: 345,
  egt: 1360,
  /** Flap angle (deg, 0 … 42). The elevator trim position lives in `afcs.trim` (wheel, MET and autotrim share it). */
  flapAng: 0,
  // Normalized heat accumulated during ground operation. The AFM gives no trip temperature or timing.
  pitotWarmth: 0,
  // Pilot-entered starting estimate and sensed use, independent of subsequent changes to either tank.
  totalizer: { remaining: initialSim.fuel.qL + initialSim.fuel.qR, used: 0 },
  /** Key START hold time left, cranking time (s), starvation timer, priming (s of pump+RICH), time since the engine fired (−1 = settled). */
  startTimer: 0,
  crankT: 0,
  starve: 0,
  prime: 0,
  fireT: -1,
  /** Oil lost (0..1) with the oil-leak failure; trim wheel rate (for the Bowden-cable particles). */
  oilLoss: 0,
  trimRate: 0,
  /** `afcs.trim` on the previous frame, for `trimRate`. */
  trimPrev: CRUISE_TRIM,
  // Accumulate between one-second store publications. Checkpoints include even a fractional second of use.
  pending: { seconds: 0, qL: 0, qR: 0, ah: 0, emergencyMinutes: 0 },
  /** Fuel gauge pointers (long-range tanks: full reads 24, holds 16 while the ungauged 3 gal is used). */
  gaugeL: 21,
  gaugeR: 20,
  /** Effective control positions shown on the sticks and surfaces (pilot or autopilot servos). */
  eff: { pitch: 0, roll: 0, yaw: 0 },
  fs: cruiseFlight(),
  afcs: { ...gfc700Init(), trim: CRUISE_TRIM },
  /** Failures injected from the Autopilot panel (merged with failures derived from lost LRUs each tick). */
  afcsUser: {} as Gfc700Fail,
  /** Last AFCS failure set applied (so it is only re-applied on change). */
  afcsDerived: "",
});
export const live = initialLive();

/* ---------- electrical ---------- */

export type BusId = "ess" | "main" | "av";

export interface Elec extends Record<BusId, number> {
  /** Relay-box bus bar live (battery relay closed or external power), battery state, alternator. */
  bar: boolean;
  batOk: boolean;
  batDead: boolean;
  altOn: boolean;
  altFeed: boolean;
  tieClosed: boolean;
  mstr: boolean;
  /** Battery (or external power) reaches ESSENTIAL through BATT 70 A; both tie breakers (ESS TIE, MAIN TIE) are in. */
  essBat: boolean;
  tieCb: boolean;
  /** The alternator feeds ESSENTIAL (through the tie relay or the bypass diode). */
  essAlt: boolean;
  batCharging: boolean;
  batFrac: number;
  volts: number;
  amps: number;
  load: number;
  endurance: number;
  /** Current drawn from the battery (A); 0 while the alternator or external power carries the buses. */
  batLoad: number;
  emergDead: boolean;
  pfd: boolean;
  mfd: boolean;
  ahrs: boolean;
  adc: boolean;
  gia1: boolean;
  gia2: boolean;
  com1: boolean;
  com2: boolean;
  xpdr: boolean;
  audio: boolean;
  gea: boolean;
  gdl: boolean;
  tasPwr: boolean;
  usbPwr: boolean;
  stbyAtt: boolean;
  floodPwr: boolean;
  pitotPwr: boolean;
  pitotAmps: number;
  flapsPwr: boolean;
  flapMotor: boolean;
  landPwr: boolean;
  taxiPwr: boolean;
  posPwr: boolean;
  strobePwr: boolean;
  instPwr: boolean;
  pumpPwr: boolean;
  cduFan: boolean;
  avFan: boolean;
  afcsPwr: boolean;
  starterPwr: boolean;
  starterOn: boolean;
}

/** Typical loads (A) from the Garmin GFC 700 / DA40 electrical load analysis (duty-cycle averaged). */
const LOAD = {
  pfd: 2.5,
  mfd: 2.5,
  gia1: 2.33,
  gia2: 2.33,
  ahrs: 0.3,
  adc: 0.6,
  gea: 1.02,
  xpdr: 1.4,
  audio: 1.75,
  stby: 0.55,
  servos: 1.5,
  gdl: 0.35,
  relays: 0.7,
  strobe: 3.4,
  position: 3.4,
  landing: 1.2,
  taxi: 1.2,
  inst: 1.19,
  flood: 0.5,
  pitot: 5.8, // ELA pp. 6, 8: element current, with a 0.20 duty factor in the in-flight load analysis
  pump: 2.2,
  flaps: 3.0,
  fans: 0.64,
  field: 2.6,
};
/** Battery: 11 Ah lead-acid, 70 % available = 7.7 Ah (ELA). Emergency pack: 1 h 30 min (AFM 7.11). */
const RECHARGE_AMPS = 6; // illustrative recharge current used by the ammeter and charge integrator
export const BAT_AH = 7.7,
  EMERG_MIN = 90;

/**
 * Electrical solver (AMM-E Fig. 2-3, GFC 700 configuration).
 * Battery → battery relay (BAT switch) → BATT 70 A → ESSENTIAL. Alternator → ALT 70 A → MAIN.
 * ESSENTIAL ↔ ESS TIE 25 A ↔ tie relay (opened by ESS. BUS ON) ‖ bypass diode (MAIN → ESS only) ↔ MAIN TIE 25 A ↔ MAIN.
 * MAIN → AV BUSS 25 A → avionics master relay → MAIN AVIONICS. Both relay coils are fed through MSTR CNTRL 2 A on ESSENTIAL.
 * Sources disagree on one case: with BATT and ESS TIE pulled (AFMS smoke procedure) ESSENTIAL is dead, so by the schematic the
 * relay coils lose power, but the approved AFMS (p. 31) says this "restores power to the main and avionics busses". The model
 * follows the AFMS: the avionics relay needs the AVIONIC MASTER switch and the MSTR CNTRL breaker, not a live ESSENTIAL bus.
 * HORIZON 3 A (ESSENTIAL) or the emergency battery (HORIZON EMERGENCY switch) feeds the standby attitude and the flood light.
 *
 * Alternator excitation: the field is fed from MAIN (MAIN → ALT CONT → ALT switch → regulator), so a stopped or
 * switched-off alternator can only come online while MAIN is live from the battery or external power; once online it keeps its own field
 * alive through MAIN. `prev` is the last solution (the store passes it) and says whether it was online; without one
 * (the initial state, in cruise) it is.
 */
export type ElectricalMemory = Pick<Elec, "altOn">;

export function solve(s: Sim, prev?: ElectricalMemory): Elec {
  const excited = prev ? prev.altOn : true;
  const e = s.elec,
    cb = (n: string) => !s.cb[n];
  const batCharge = e.usedAh < BAT_AH;
  const batOk = e.bat && !e.fail.bat && batCharge;
  const bar = batOk || e.ext;
  const essBat = bar && cb("BATT");
  const tie = cb("ESS TIE") && cb("MAIN TIE");
  const mstrCb = cb("MSTR CNTRL");
  // MAIN from the battery alone (tie relay closed unless ESS BUS ON has power to open it)
  const mainBat = essBat && tie && !(e.essBus && mstrCb);
  // field supply: MAIN live from the battery, or the alternator already online and feeding MAIN (self-excited)
  const field = mainBat || (excited && cb("ALT"));
  const altOn = s.eng.running && e.alt && !e.fail.alt && cb("ALT CONT") && cb("ALT PROT") && field;
  const altFeed = altOn && cb("ALT");
  const essAlt = altFeed && tie; // through the tie relay or the bypass diode
  const essOn = essBat || essAlt;
  const mstr = essOn && mstrCb;
  const tieClosed = !(e.essBus && mstr);
  const mainOn = altFeed || (essBat && tie && tieClosed);
  const mainFromBat = mainOn && !altFeed;
  // avionics relay coil: MSTR CNTRL on ESSENTIAL (AMM-E); the AFMS outcome with ESSENTIAL dead is kept (see above)
  const avOn = mainOn && cb("AV BUSS") && e.avMaster && mstrCb;
  const pw = (bus: boolean, name: string) => bus && cb(name);

  // loads
  const pfd = pw(essOn, "PFD") && !s.avx.pfdFail,
    mfd = pw(mainOn, "MFD") && !s.avx.mfdFail;
  const ahrs = pw(essOn, "AHRS") && !s.avx.ahrsFail,
    adc = pw(essOn, "ADC") && !s.avx.adcFail;
  const gia1 = pw(essOn, "GPS/NAV 1"),
    com1 = pw(essOn, "COM 1"),
    gia2 = pw(avOn, "GPS/NAV 2"),
    com2 = pw(avOn, "COM 2");
  const xpdr = pw(essOn, "XPDR"),
    audio = pw(essOn, "AUDIO"),
    gea = pw(essOn, "ENG INST");
  const gdl = pw(avOn, "GDL 69"),
    afcsPwr = pw(avOn, "AFCS");
  const horizonNormal = pw(essOn, "HORIZON");
  const pitotPwr = pw(essOn, "PITOT"),
    flapsPwr = pw(essOn, "FLAPS"),
    landPwr = pw(essOn, "LANDING");
  const pitotAmps =
    pitotPwr && s.pitot.heat && !s.pitot.heaterFail && !s.pitot.thermalOpen ? LOAD.pitot * (s.air ? 0.2 : 1) : 0;
  const flapMotor = flapsPwr && s.flaps.cmd !== s.flaps.detent;
  const taxiPwr = pw(mainOn, "TAXI/MAP"),
    posPwr = pw(mainOn, "POSITION"),
    strobePwr = pw(mainOn, "STROBE"),
    instPwr = pw(mainOn, "INST");
  const pumpPwr = pw(mainOn, "FUEL PUMP"),
    cduFan = pw(mainOn, "CDU FAN"),
    avFan = pw(mainOn, "AV FAN");
  const L = s.lights;
  // per-bus loads (A): ESSENTIAL, MAIN (incl. the alternator field), MAIN AVIONICS
  const ld = { ess: essOn ? LOAD.relays : 0, main: 0, av: 0 };
  const add = (bus: BusId, on: boolean, a: number) => {
    if (on) ld[bus] += a;
  };
  add("ess", pfd, LOAD.pfd);
  add("main", mfd, LOAD.mfd);
  add("ess", gia1, LOAD.gia1);
  add("av", gia2, LOAD.gia2);
  add("ess", ahrs, LOAD.ahrs);
  add("ess", adc, LOAD.adc);
  add("ess", gea, LOAD.gea);
  add("ess", xpdr, LOAD.xpdr);
  add("ess", audio, LOAD.audio);
  add("ess", horizonNormal && !e.emerg, LOAD.stby);
  add("av", afcsPwr, LOAD.servos);
  add("av", gdl, LOAD.gdl);
  add("main", strobePwr && L.strobe, LOAD.strobe);
  add("main", posPwr && L.position, LOAD.position);
  add("ess", landPwr && L.landing, LOAD.landing);
  add("main", taxiPwr && L.taxi, LOAD.taxi);
  add("main", instPwr && L.instr > 0, LOAD.inst * L.instr);
  add("ess", pw(essOn, "FLOOD") && L.flood > 0 && !e.emerg, LOAD.flood * L.flood);
  ld.ess += pitotAmps;
  add("ess", flapMotor, LOAD.flaps);
  add("main", pumpPwr && s.fuel.pump, LOAD.pump);
  add("main", cduFan, LOAD.fans / 2);
  add("main", avFan, LOAD.fans / 2);
  add("main", altOn, LOAD.field);
  const load = ld.ess + ld.main + ld.av;

  // battery state while it carries ESSENTIAL (and MAIN through the closed tie) without the alternator or external power
  const onBattery = essBat && !essAlt && !e.ext;
  const batLoad = onBattery ? ld.ess + (mainFromBat ? ld.main + ld.av : 0) : 0;
  const endurance = batLoad > 0 ? ((BAT_AH - e.usedAh) / batLoad) * 60 : 0;
  const batFrac = e.usedAh / BAT_AH;
  const vBat = 24.8 - 2.6 * Math.min(batFrac, 1);
  const vAlt = 28.0;
  const r = (v: number) => Math.round(v * 10) / 10;
  const ess = !essOn ? 0 : essAlt ? (tieClosed ? vAlt : vAlt - 0.7) : e.ext ? 28.0 : vBat;
  const main = !mainOn ? 0 : altFeed ? vAlt : ess;
  const av = avOn ? main : 0;
  const batCharging = e.bat && !e.fail.bat && cb("BATT") && (essAlt || e.ext);
  // AMPS: alternator output current (sensor on the ALT breaker cable) = the loads it carries + battery recharge
  const altLoad = altFeed ? ld.main + ld.av + (essAlt ? ld.ess : 0) : 0;
  const amps = altFeed ? altLoad + (batCharging && essAlt ? (e.usedAh > 0 ? RECHARGE_AMPS : 1.5) : 0) : 0;

  // starter: START 5 A (ESSENTIAL) → key START contact → START relay → starter fed straight from the relay-box bus bar
  const starterPwr = bar && essOn && cb("START");
  const starterOn = starterPwr && (s.eng.key === "START" || (s.eng.fail.starterStuck && s.eng.running));

  const emergDead = e.emergencyMinutes >= EMERG_MIN;
  return {
    ess: r(ess),
    main: r(main),
    av: r(av),
    bar,
    batOk,
    batDead: e.bat && !e.fail.bat && !batCharge,
    altOn,
    altFeed,
    tieClosed,
    mstr,
    essBat,
    tieCb: tie,
    essAlt,
    batCharging,
    batFrac: Math.min(batFrac, 1),
    volts: r(ess),
    amps: Math.round(amps),
    load: r(load),
    endurance: Math.round(endurance),
    batLoad: r(batLoad),
    emergDead,
    pfd,
    mfd,
    ahrs,
    adc,
    gia1,
    gia2,
    com1,
    com2,
    xpdr,
    audio,
    gea,
    gdl,
    tasPwr: pw(avOn, "TAS"),
    usbPwr: pw(avOn, "USB"),
    stbyAtt: e.emerg ? !emergDead : horizonNormal,
    floodPwr: e.emerg ? !emergDead : pw(essOn, "FLOOD"),
    pitotPwr,
    pitotAmps,
    flapsPwr,
    flapMotor,
    landPwr,
    taxiPwr,
    posPwr,
    strobePwr,
    instPwr,
    pumpPwr,
    cduFan,
    avFan,
    afcsPwr,
    starterPwr,
    starterOn,
  };
}

/** Net main-battery use (Ah) over a period at the current load. */
export const chargeUsed = (E: Elec, seconds: number) =>
  ((E.batCharging && E.batFrac > 0 ? -RECHARGE_AMPS : E.batLoad) * seconds) / 3600;

export function advanceElectricalTime(s: Sim, E: Elec, seconds: number) {
  s.elec.usedAh = clamp(s.elec.usedAh + chargeUsed(E, seconds), 0, BAT_AH);
  if (s.elec.emerg) s.elec.emergencyMinutes = Math.min(EMERG_MIN, s.elec.emergencyMinutes + seconds / 60);
}

export function settleResources(s: Sim, sample: typeof live) {
  const p = sample.pending;
  s.elec.usedAh = clamp(s.elec.usedAh + p.ah, 0, BAT_AH);
  s.elec.emergencyMinutes = Math.min(EMERG_MIN, s.elec.emergencyMinutes + p.emergencyMinutes);
  s.fuel.qL = Math.max(0, s.fuel.qL - p.qL);
  s.fuel.qR = Math.max(0, s.fuel.qR - p.qR);
  return () => {
    p.seconds = p.ah = p.emergencyMinutes = p.qL = p.qR = 0;
  };
}

/** AFM 7-13/14: with the valve closed, each positive toe-pedal stroke adds pressure on its own side.
 * Pressure and pedal travel are normalized schematic quantities. */
export function setBrakePedals(gear: Sim["gear"], diff: number) {
  if (gear.park) {
    for (const side of ["L", "R"] as const) {
      const sign = side === "L" ? -1 : 1;
      const stroke = Math.max(0, sign * diff) - Math.max(0, sign * gear.diff);
      gear.held[side] = Math.min(1, gear.held[side] + Math.max(0, stroke));
    }
  }
  gear.diff = diff;
}

export function setBrakeValve(gear: Sim["gear"], closed: boolean) {
  if (closed === gear.park) return;
  gear.park = closed;
  gear.held = { L: closed ? Math.max(0, -gear.diff) : 0, R: closed ? Math.max(0, gear.diff) : 0 };
}

/* ---------- engine & fuel helpers ---------- */

/** Fuel available at the engine from the selected tank. */
/** Independent magnetos and manually selected alternate induction; failure thresholds are illustrative. */
export const ignitionAvailable = (s: Sim) =>
  (["L", "BOTH", "START"].includes(s.eng.key) && !s.eng.fail.magL) ||
  (["R", "BOTH", "START"].includes(s.eng.key) && !s.eng.fail.magR);
/** Mechanical pumping continues while starter-driven or windmilling, independently of combustion. */
export const engineTurning = (s: Sim, E: Elec, sample: typeof live = live) =>
  s.eng.running || E.starterOn || sample.rpm > 100;
export const inductionAvailable = (s: Sim) => !s.eng.fail.intakeBlocked || s.eng.altAir;

export const fuelAvail = (s: Sim) => s.fuel.sel !== "OFF" && (s.fuel.sel === "L" ? s.fuel.qL : s.fuel.qR) > 0;
/** Selected-tank fuel must also have an available driven mechanical pump or powered electric backup. */
export const fuelDeliveryAvailable = (s: Sim, E: Elec, sample: typeof live = live) =>
  fuelAvail(s) && ((engineTurning(s, E, sample) && !s.eng.fail.mechPump) || (s.fuel.pump && E.pumpPwr));
/** Governor target RPM for a blue RPM lever position 0..1 (low-RPM stop not in the AFM: assumed 1,800). */
export const govRpmFor = (lever: number) => Math.round(1800 + 900 * lever);
export const govRpm = (s: Sim) => govRpmFor(s.eng.rpmLever);
/** Blade angle at 0.75 R (MTV-12-B/183-59b: 11.0° fine … 30.0° coarse), from how hard the governor is working. */
export function bladeAngle(s: Sim, rpm: number, sample: typeof live = live) {
  if (rpm < 300 || s.eng.fail.governor || sample.oilP < 15) return 11;
  const fineRpm = 650 + s.eng.throttle * 2350 + (s.air ? sample.fs.ias * 4 : 0);
  return Math.max(11, Math.min(30, 11 + (fineRpm - rpm) / 45));
}

/** Long-range tank gauge target (GFC 700 AFMS §7.10): full reads 24; between 19 and 16 gal it sits at 16 (ungauged fuel). */
export const gaugeTarget = (q: number) => (q > 19 ? Math.min(q, 24) : q >= 16 ? 16 : q);

/** Stall speeds (KIAS, 0° bank) at 1,200 kg / 2,646 lb (AFM 5.3.4, p. 5-8): UP 53, T/O 52, LDG 52. */
export const STALL_KIAS: Record<FlapSel, number> = { 0: 53, 1: 52, 2: 52 };
/** Linear interpolation between achieved detents is illustrative. T/O and LDG share the same tabulated speed. */
export const stallSpeed = (flapAngle: number) =>
  STALL_KIAS[0] + (STALL_KIAS[1] - STALL_KIAS[0]) * clamp(flapAngle / 20, 0, 1);
/** Stall horn (AFM 7.13): pneumatic, sounds from about 10 kt down to at least 5 kt above the stall. 0 = quiet … 1 = loud. */
export function hornLevel(s: Sim, sample: typeof live = live) {
  if (s.stall.blocked) return 0;
  const vs = stallSpeed(sample.flapAng);
  const ias = s.air ? Math.min(sample.fs.ias, s.stall.ias) : s.stall.ias;
  if (ias < 30) return 0; // no airflow, no suction at the orifice
  const m = ias - vs;
  return m > 10 ? 0 : Math.min(1, (10 - m) / 5);
}

/* ---------- lights ---------- */
let litFor: { s: Sim | null; E: Elec | null; r: { land: boolean; taxi: boolean; pos: boolean; strobe: boolean } } = {
  s: null,
  E: null,
  r: { land: false, taxi: false, pos: false, strobe: false },
};
/** Exterior lights lit (switch on and powered). Cached per store state: the scene asks for it many times per frame. */
export function extLit(s: Sim, E: Elec) {
  if (litFor.s === s && litFor.E === E) return litFor.r;
  const L = s.lights;
  litFor = {
    s,
    E,
    r: {
      land: L.landing && E.landPwr,
      taxi: L.taxi && E.taxiPwr,
      pos: L.position && E.posPwr,
      strobe: L.strobe && E.strobePwr,
    },
  };
  return litFor.r;
}

/* ---------- G1000 annunciations (AFMS 190-00492-10 §2.6, CRG 190-00324-10 p. 61) ---------- */

export type { CasLevel };

export const engineDataAvailable = (E: Elec) => E.gea && (E.gia1 || E.gia2);

export const fuelFlowAvailable = (s: Sim, E: Elec) => !s.fuel.flowSignalLost && engineDataAvailable(E);

/** The DA40 ENGINE page softkeys are available on the MFD in normal display mode. */
export function fuelPageAvailable(s: Sim, E: Elec) {
  const display = displays(s, E);
  return display.mfd && !display.mfdRev;
}

/**
 * Annunciation window text, exactly as listed for the DA 40. Engine, fuel, door, starter and pitot-heat
 * sensing comes through the GEA 71 (ENG INST breaker) and a GIA to the displays.
 */
export function annunciations(s: Sim, E: Elec, sample: typeof live = live): [CasLevel, string][] {
  const m: [CasLevel, string][] = [];
  if (engineDataAvailable(E)) {
    const fuelPressure = fuelPressureState(sample.fuelP);
    if (sample.oilP < 25) m.push(["w", "OIL PRES LO"]);
    if (fuelPressure === "low") m.push(["w", "FUEL PRES LO"]);
    if (fuelPressure === "high") m.push(["w", "FUEL PRES HI"]);
    if (s.eng.running && !E.altFeed) m.push(["w", "ALTERNATOR"]);
    if (E.starterOn && s.eng.key !== "START") m.push(["w", "STARTER ENGD"]);
    if (s.doors.canopy !== "CLOSED" || !s.doors.rear) m.push(["w", "DOOR OPEN"]);
    if (!s.pitot.heat) m.push(["c", "PITOT OFF"]);
    else if (!E.pitotAmps) m.push(["c", "PITOT FAIL"]);
    if (s.fuel.qL < 3) m.push(["c", "L FUEL LOW"]);
    if (s.fuel.qR < 3) m.push(["c", "R FUEL LOW"]);
    if (E.volts < 24) m.push(["c", "LOW VOLTS"]);
  }
  if (E.pfd && !E.cduFan) m.push(["a", "PFD FAN FAIL"]);
  if (E.mfd && !E.cduFan) m.push(["a", "MFD FAN FAIL"]);
  if ((E.gia1 || E.gia2) && !E.avFan) m.push(["a", "GIA FAN FAIL"]);
  return m;
}

/** Display state: which screens are lit and whether they show the composite (reversionary) format. */
export function displays(s: Sim, E: Elec) {
  const pfd = E.pfd,
    mfd = E.mfd;
  return { pfd, mfd, pfdRev: pfd && (s.avx.backup || !mfd), mfdRev: mfd && (s.avx.backup || !pfd) };
}

/**
 * Circuit-breaker panel (SMM Fig. 2-1, right of the MFD), grouped by bus as in the GFC 700 distribution
 * schematic: [bus, label, source, fitted breakers in panel order]. Face layout and ratings from XLS Intro slide 17.
 */
export const BUSES: [BusId, string, string, [string, number?][]][] = [
  [
    "ess",
    "ESSENTIAL BUS",
    "Battery via BATT 70 A · alternator via tie relay or bypass diode",
    [
      ["HORIZON", 3],
      ["ADC", 5],
      ["AHRS", 5],
      ["PFD", 5],
      ["PITOT", 10],
      ["FLAPS", 5],
      ["AUDIO", 5],
      ["COM 1", 5],
      ["GPS/NAV 1", 5],
      ["XPDR", 5],
      ["LANDING", 5],
      ["FLOOD", 5],
      ["BATT", 70],
      ["ESS TIE", 25],
      ["MSTR CNTRL", 2],
      ["ENG INST", 5],
      ["START", 5],
    ],
  ],
  [
    "main",
    "MAIN BUS",
    "Alternator via ALT 70 A · battery via ESS TIE → tie relay → MAIN TIE",
    [
      ["MAIN TIE", 25],
      ["MFD", 5],
      ["CDU FAN", 3],
      ["FUEL PUMP", 5],
      ["ALT", 70],
      ["ALT CONT", 5],
      ["ALT PROT", 5],
      ["INST", 3],
      ["STROBE", 5],
      ["POSITION", 5],
      ["TAXI/MAP", 5],
      ["AV FAN", 3],
      ["AV BUSS", 25],
    ],
  ],
  [
    "av",
    "MAIN AVIONICS BUS",
    "MAIN via AV BUSS 25 A + avionics master relay",
    [
      ["COM 2", 5],
      ["GPS/NAV 2", 5],
      ["TAS", 3],
      ["AFCS", 5],
      ["GDL 69", 5],
      ["USB", 2],
    ],
  ],
];
/** The photo establishes the protective rating, but gives no operating current for either accessory. */
export const ACCESSORY_CB = ["TAS", "USB"];
