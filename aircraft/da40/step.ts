/**
 * Per-frame simulation: engine start (AFM 4A / AFMS §4 start procedures), governor and RPM/MAP, oil and fuel
 * pressures, temperatures, fuel starvation, flap motor, long-range fuel-gauge behaviour, and the GFC 700 +
 * flight-state stepping. Continuous values go to `live`; only discrete changes go through the store.
 */
import type { Sim, Elec } from "./model";
import { navReceiverValid, stepSurfaces, stepFlight, yokeCmd, type FlightCmd } from "@/lib/avionics/flight";
import {
  gfc700Command,
  gfc700Engaged,
  gfc700Fail,
  gfc700Power,
  gfc700Tick,
  type Gfc700Key,
  type Gfc700Mistrim,
  type Gfc700State,
} from "@/lib/avionics/gfc700";
import { clamp, lerp } from "@/lib/math";
import {
  AFCS_CFG,
  BAT_AH,
  EMERG_MIN,
  RECHARGE_AMPS,
  DA40_FLIGHT,
  FLAP_ANGLES,
  flapDetent,
  fuelFlowAvailable,
  fuelAvail,
  fuelDeliveryAvailable,
  ignitionAvailable,
  inductionAvailable,
  gaugeTarget,
  govRpm,
  live as presentationLive,
} from "./model";
import { chartHp, lycomingChartFlow } from "@/engines/model/performance";
import { M1A_CHARTS, M1A_RATED_HP } from "@/engines/io360-m1a/charts";
import { exchange } from "@/simulation/records";
import * as layout from "@/simulation/layout.generated";
import type { SimulationContext } from "@/lib/simulation";

/** Ignition key START hold (s): released when the engine fires, or after this (AFM: crank at most 10 s). */
export const START_HOLD = 6;
/** Trim that holds ~119 KIAS level with the stick centred (pilot command pitch = 1.5° + 4° × trim). */
export const trimPitch = (trim: number) => 1.5 + trim * 4;

/** M1A curve 13549 (Fig. 3-2) within its RPM range. Below the first curve, scale by RPM for the idle transition. */
export const powerFrac = (map: number, rpm: number, altFt: number, oat: number) => {
  const chartRpm = clamp(rpm, 1800, 2700);
  return clamp((chartHp(M1A_CHARTS, chartRpm, map, altFt, oat) / M1A_RATED_HP) * Math.min(1, rpm / chartRpm), 0, 1);
};

/** M1A Fig. 3-1, converted from lb/h at 6 lb/US gal. The lever-to-mixture blend and sub-chart idle flow are illustrative. */
export function runningFlow(power: number, rpm: number, mix: number) {
  const hp = power * M1A_RATED_HP;
  const at = (setting: "bestPower" | "bestEconomy") =>
    lycomingChartFlow(M1A_CHARTS.fuelFlow, clamp(rpm, 1800, 2700), hp, setting) / 6;
  return (
    Math.max(0, lerp(at("bestEconomy"), at("bestPower"), clamp((mix - 0.55) / 0.25, 0, 1))) *
    Math.min(1, rpm / 1800) *
    Math.min(1, mix / 0.55)
  );
}

/** Accumulate delivered gallons, amp-hours and standby-pack use between store publications.
 * Publish at one-second intervals and exactly when the selected supply is depleted or fully recharged. */
function accrueResources(s: Sim, E: Elec, live: typeof presentationLive, dt: number, deliveredGph: number) {
  const resources = {
    dt,
    amps: E.batCharging && E.batFrac > 0 ? -RECHARGE_AMPS : E.batLoad,
    emergency: s.elec.emerg && !E.emergDead,
    qL: s.fuel.qL,
    qR: s.fuel.qR,
    left: s.fuel.sel === "L",
    right: s.fuel.sel === "R",
    flow: deliveredGph,
    count: fuelFlowAvailable(s, E) && (E.mfd || E.pfd),
    usedAh: s.elec.usedAh,
    minutes: s.elec.emergencyMinutes,
    capacity: BAT_AH,
    duration: EMERG_MIN,
    flush: false,
  } satisfies Record<(typeof layout.Resources)[number], boolean | number>;
  exchange(layout.Operation.aircraftResources, [
    [layout.Pending, live.pending],
    [layout.Totalizer, live.totalizer],
    [layout.Resources, resources],
  ]);
  return resources.flush;
}

// Keep the performance tables shared with the standalone M1A (Fig. 3-1 and 3-2).
const { performance, fuelFlow } = M1A_CHARTS;
const charts = [
  M1A_RATED_HP,
  fuelFlow.slope,
  performance.lines.length,
  ...performance.lines.flatMap((l) => [l.rpm, l.ftMap, l.hp20k, ...l.a, ...l.b]),
  ...[fuelFlow.bestEconomy, fuelFlow.bestPower].flatMap((lines) => [
    lines.length,
    ...lines.flatMap((l) => [l.rpm, l.base]),
  ]),
];

/** PFD lost (AFMS p. 59): the AP disconnects (red, continuous tone) and the AP and FD are inoperative; MET stays available. */
function pfdLost(st: Gfc700State): Gfc700State {
  if (!st.ap && !st.fd && !st.cws) return st;
  const off: Gfc700State = {
    ...st,
    fd: false,
    cws: false,
    lat: "ROL",
    latArm: null,
    apr: false,
    src: null,
    vert: "PIT",
    vertArm: [],
    latFlash: null,
    vertFlash: null,
  };
  return st.ap ? { ...off, ap: false, apFlash: { kind: "abnormal", until: Infinity }, tone: Infinity } : off;
}
/** AFCS keys that still work with the PFD lost: manual electric trim and AP DISC (acknowledge). */
export const PFD_LOST_KEYS: Gfc700Key[] = ["TRIM_UP", "TRIM_DN", "TRIM_UP_HOLD", "TRIM_DN_HOLD", "AP_DISC"];

export function stepModel(context: SimulationContext<Sim, Elec, typeof presentationLive>, dt: number) {
  const { store: sim, live } = context;
  const store = sim.getState(),
    up = store.update;
  let { s, E } = store;
  const g = s.eng,
    fs = live.fs;

  // ---------- ignition key: START springs back to BOTH when released (spring return assumed; AFM 7-20 is silent) ----------
  if (g.key === "START") {
    live.startTimer -= dt;
    if (live.startTimer <= 0)
      up((d) => {
        d.eng.key = "BOTH";
      });
  }
  ({ s, E } = sim.getState());
  const engine = s.eng,
    avail = fuelAvail(s);
  const result = { running: engine.running, released: false, power: 0, delivering: false };
  const input = {
    dt,
    diamond: true,
    air: s.air,
    ias: fs.ias,
    alt: fs.alt,
    oat: s.pitot.oat,
    throttle: engine.throttle,
    mix: engine.mix,
    starter: E.starterOn,
    available: avail,
    mechPump: engine.fail.mechPump,
    governor: engine.fail.governor,
    govRpm: govRpm(s),
    oilLeak: engine.fail.oilLeak,
    pumping: s.fuel.pump && E.pumpPwr && avail,
    fed: fuelDeliveryAvailable(s, E, live),
    ignition: ignitionAvailable(s),
    induction: inductionAvailable(s),
    single: engine.key === "L" || engine.key === "R" || engine.fail.magL || engine.fail.magR,
    fuelHi: engine.fail.fuelHi,
    alternate: engine.altAir,
  } satisfies Record<(typeof layout.PistonInput)[number], boolean | number>;
  exchange(
    layout.Operation.aircraftLycoming,
    [
      [layout.Piston, live],
      [layout.PistonResult, result],
      [layout.Mooney, {}],
    ],
    [
      [layout.PistonInput, input],
      [layout.MooneyInput, {}],
    ],
    charts,
  );
  if (engine.running !== result.running || result.released) {
    up((d) => {
      d.eng.running = result.running;
      if (result.released && d.eng.key === "START") d.eng.key = "BOTH";
    });
    ({ s, E } = sim.getState());
  }
  const pwr = result.power;
  if (accrueResources(s, E, live, dt, result.delivering ? live.ff : 0)) {
    up(() => {}); // settle this sample and solve the resulting bus and fuel state
    ({ s, E } = sim.getState());
  }

  const systems = {
    dt,
    flapsPwr: E.flapsPwr,
    target: FLAP_ANGLES[s.flaps.cmd],
    warming: !s.air && E.pitotAmps > 0,
    qL: s.fuel.qL,
    qR: s.fuel.qR,
    targetL: gaugeTarget(s.fuel.qL),
    targetR: gaugeTarget(s.fuel.qR),
  } satisfies Record<(typeof layout.DiamondSystemsInput)[number], number | boolean>;
  exchange(layout.Operation.aircraftDiamond, [[layout.DiamondSystems, live]], [[layout.DiamondSystemsInput, systems]]);
  const detent = flapDetent(live.flapAng);
  if (detent !== s.flaps.detent) {
    up((d) => {
      d.flaps.detent = detent;
    });
    ({ s, E } = sim.getState());
  }

  if ((!s.pitot.thermalOpen && live.pitotWarmth === 1) || (s.pitot.thermalOpen && live.pitotWarmth === 0)) {
    up((d) => {
      d.pitot.thermalOpen = live.pitotWarmth === 1;
    });
    ({ s, E } = sim.getState());
  }

  // ---------- GFC 700 and flight state ----------
  const fail = { att: !E.ahrs, hdg: !E.ahrs, air: !E.adc };
  live.fs = {
    ...fs,
    onGround: !s.air,
    oat: s.pitot.oat,
    fail,
    navValid: navReceiverValid(fs.navSrc, E.gia1, E.gia2),
  };
  // AFMS p. 59: GIA 1 lost → AP, FD and MET inoperative; GIA 2 lost → AP & MET lost, FD available (red AFCS);
  // PFD lost → AP disconnects, AP and FD inoperative, MET available
  live.afcs = gfc700Power(live.afcs, E.afcsPwr && E.gia1, live.fs.t, AFCS_CFG);
  const imb = s.fuel.qL - s.fuel.qR,
    U = live.afcsUser;
  const mistrim: Gfc700Mistrim | null =
    U.mistrim ?? (live.afcs.ap && Math.abs(imb) > 8 ? (imb > 0 ? "AIL→" : "←AIL") : null);
  const want = { pitch: !!U.pitch, roll: !!U.roll, trim: !!U.trim, pft: !!U.pft, sys: !!U.sys || !E.gia2, mistrim };
  const key = JSON.stringify(want);
  if (live.afcs.powered && key !== live.afcsDerived) {
    live.afcs = gfc700Fail(live.afcs, want, live.fs.t);
    live.afcsDerived = key;
  }
  if (!live.afcs.powered) live.afcsDerived = "";
  if (live.afcs.powered && !E.pfd) live.afcs = pfdLost(live.afcs);
  const engaged = gfc700Engaged(live.afcs);
  const ap = engaged ? gfc700Command(live.afcs, live.fs, AFCS_CFG) : null;
  const cmd: FlightCmd = ap ?? yokeCmd(s.ctrl.roll, s.ctrl.pitch, trimPitch(live.afcs.trim));
  live.fs = stepFlight({ ...live.fs, power: pwr }, cmd, dt, DA40_FLIGHT);
  live.afcs = gfc700Tick(live.afcs, live.fs, AFCS_CFG);

  const eff = { ...live.eff };
  const servo = stepSurfaces("da40", dt, live.fs, s.ctrl, eff, ap, live.afcs.trim, !live.afcs.fail.trim, {
    trimPrev: live.trimPrev,
  });
  if (servo.trim !== live.afcs.trim) live.afcs = { ...live.afcs, trim: servo.trim };
  live.eff = eff;
  live.trimRate = servo.trimRate;
  live.trimPrev = servo.trimPrev;
}
