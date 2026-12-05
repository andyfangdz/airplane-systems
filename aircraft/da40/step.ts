/**
 * Per-frame simulation: engine start (AFM 4A / AFMS §4 start procedures), governor and RPM/MAP, oil and fuel
 * pressures, temperatures, fuel starvation, flap motor, long-range fuel-gauge behaviour, and the GFC 700 +
 * flight-state stepping. Continuous values go to `live`; only discrete changes go through the store.
 */
import type { Sim, Elec } from "./model";
import { navReceiverValid, pitchFor, stepFlight, yokeCmd, type FlightCmd } from "@/lib/avionics/flight";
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
  chargeUsed,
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
  const p = live.pending;
  let tankEmpty = false;
  if (deliveredGph > 0 && s.fuel.sel !== "OFF") {
    const tank = s.fuel.sel === "L" ? "qL" : "qR";
    const delivered = Math.min(s.fuel[tank] - p[tank], (deliveredGph * dt) / 3600);
    p[tank] += delivered;
    if (fuelFlowAvailable(s, E) && (E.mfd || E.pfd)) {
      live.totalizer.used += delivered;
      live.totalizer.remaining = Math.max(0, live.totalizer.remaining - delivered);
    }
    tankEmpty = p[tank] >= s.fuel[tank];
  }
  p.ah += chargeUsed(E, dt);
  if (s.elec.emerg && !E.emergDead) p.emergencyMinutes += dt / 60;
  if (p.qL === 0 && p.qR === 0 && p.ah === 0 && p.emergencyMinutes === 0) return false;
  p.seconds += dt;
  const usedAh = s.elec.usedAh + p.ah;
  const batteryLimit = (p.ah > 0 && usedAh >= BAT_AH) || (p.ah < 0 && usedAh <= 0);
  const packEmpty = p.emergencyMinutes > 0 && s.elec.emergencyMinutes + p.emergencyMinutes >= EMERG_MIN;
  return p.seconds >= 1 - 1e-9 || tankEmpty || batteryLimit || packEmpty;
}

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
  const cranking = E.starterOn && !s.eng.running;
  live.crankT = E.starterOn ? live.crankT + dt : 0;
  const avail = fuelAvail(s);
  const pumping = s.fuel.pump && E.pumpPwr && avail;
  const fuelFed = fuelDeliveryAvailable(s, E, live);

  // ---------- priming and starting ----------
  if (!s.eng.running) {
    const windmilling = live.rpm > 100 && !cranking; // the turning engine draws the fuel through instead of pooling it
    if (pumping && s.eng.mix > 0.5 && !windmilling)
      live.prime = Math.min(12, live.prime + dt); // electric pump ON + mixture RICH = priming
    else if (cranking && s.eng.mix <= 0.05 && s.eng.throttle > 0.35)
      live.prime = Math.max(0, live.prime - dt * 1.5); // flooded start: mixture LEAN, throttle half
    else live.prime = Math.max(0, live.prime - dt * (windmilling ? 1 : 0.03));
    const flooded = live.prime > 7,
      ign = ignitionAvailable(s) && inductionAvailable(s);
    // windmilling relight in flight (AFM 3.2.4): fuel back at the engine with the ignition on and the mixture rich enough
    const relight =
      s.air && !cranking && live.rpm > 500 && fuelFed && ign && s.eng.mix > 0.3 && live.fuelP >= 8 && !flooded;
    if (relight) {
      live.prime = 0;
      live.fireT = -1;
      up((d) => {
        d.eng.running = true;
      });
    } else if (cranking && fuelFed && ign) {
      const primed = live.prime >= 1 && !flooded;
      const fires =
        (primed && live.crankT > 1.0) || (!flooded && live.prime < 1 && s.eng.mix > 0.3 && live.crankT > 3.5);
      // it fires: the pilot lets the key spring back to BOTH
      if (fires) {
        live.prime = 0;
        live.fireT = 0;
        live.startTimer = 0;
        up((d) => {
          d.eng.running = true;
          if (d.eng.key === "START") d.eng.key = "BOTH";
        });
      }
    }
  }
  ({ s, E } = sim.getState());

  // ---------- fuel pressure: engine-driven pump + electric pump ----------
  const mechNom = live.rpm > 500 ? 16 + 12 * clamp((live.rpm - 600) / 2100, 0, 1) : live.rpm > 100 ? 4 : 0;
  // pressure-regulation failure: the engine-driven pump delivers well above the 35 psi red line
  const mech = s.eng.fail.mechPump ? 0 : s.eng.fail.fuelHi && mechNom > 0 ? mechNom + 14 : mechNom;
  const elecP = pumping ? 26 : 0;
  const fuelPT = !avail ? 0 : Math.max(mech, elecP) + (mech > 0 && elecP > 0 ? 2 : 0);
  live.fuelP = lerp(live.fuelP, fuelPT, clamp(dt * 3, 0, 1));

  // ---------- running checks: key OFF, mixture cut-off, starvation ----------
  if (s.eng.running) {
    if (live.fireT >= 0) {
      live.fireT += dt;
      if (s.eng.mix > 0.05) live.fireT = -1;
    }
    const cutoff = s.eng.mix <= 0.05 && (live.fireT < 0 || live.fireT > 3);
    const starved = !avail || live.fuelP < 8 || !inductionAvailable(s);
    live.starve = starved ? live.starve + dt : 0;
    if (!ignitionAvailable(s) || cutoff || live.starve > 3) {
      live.starve = 0;
      live.fireT = -1;
      up((d) => {
        d.eng.running = false;
      });
    }
  }
  ({ s, E } = sim.getState());
  const run = s.eng.running;

  // ---------- RPM: governor (blue lever) or fine-pitch stop (throttle) ----------
  const gov = govRpm(s),
    govOk = !s.eng.fail.governor && live.oilP >= 15;
  const fine = 650 + s.eng.throttle * 2350 + (s.air ? fs.ias * 4 : 0);
  let target = 0;
  const windmill = s.air && fs.ias > 65 ? 600 + (fs.ias - 65) * 12 : 0; // windmilling (AFM 3-17: keeps turning above ~65 KIAS)
  if (run) {
    target = govOk ? Math.min(fine, gov) : Math.min(fine, 2950);
    if ((s.eng.key === "L" || s.eng.key === "R" || s.eng.fail.magL || s.eng.fail.magR) && fine <= gov + 30)
      target -= 90; // single-magneto drop below the governing range
    if (s.eng.mix < 0.25) target -= (0.25 - s.eng.mix) * 1600; // too lean: rough running
  } else if (cranking) target = Math.max(260, windmill);
  else target = windmill;
  live.rpm = lerp(live.rpm, target, clamp(dt * (target > live.rpm ? 2.0 : 1.2), 0, 1));
  if (live.rpm < 3) live.rpm = 0;

  // ---------- MAP, power, fuel flow ----------
  const ambient = 29.92 - (s.air ? fs.alt / 1000 : 0.19);
  const mapT = run
    ? Math.min(ambient, 10 + 19.5 * Math.pow(s.eng.throttle, 0.85) - (s.air ? fs.alt / 1000 : 0) * 0.15) -
      (s.eng.altAir ? 0.8 : 0)
    : ambient;
  live.map = lerp(live.map, mapT, clamp(dt * 3, 0, 1));
  const pwr = run ? powerFrac(live.map, live.rpm, fs.alt, s.pitot.oat) : 0;
  const delivering = fuelFed && s.eng.mix > 0.05 && (run || (pumping && s.eng.mix > 0.5));
  const ffT = !delivering ? 0 : run ? runningFlow(pwr, live.rpm, s.eng.mix) : 4;
  live.ff = lerp(live.ff, ffT, clamp(dt * 2, 0, 1));

  if (accrueResources(s, E, live, dt, delivering ? live.ff : 0)) {
    up(() => {}); // settle this sample and solve the resulting bus and fuel state
    ({ s, E } = sim.getState());
  }

  // ---------- oil and temperatures ----------
  const oatF = s.pitot.oat * 1.8 + 32;
  const oilTT = run ? 160 + 55 * pwr + (s.pitot.oat - 15) * 0.8 : oatF;
  live.oilT = lerp(live.oilT, oilTT, clamp(dt / 40, 0, 1));
  // oil loss: pressure decays over ~40 s; below 15 psi the governor loses oil and the blades go to fine pitch (AFM 7-22)
  live.oilLoss = s.eng.fail.oilLeak ? Math.min(1, live.oilLoss + dt / 40) : 0;
  const oilPT =
    run || live.rpm > 300
      ? (35 + 45 * clamp((live.rpm - 600) / 2100, 0, 1) + clamp((180 - live.oilT) * 0.2, 0, 15)) * (1 - live.oilLoss)
      : 0;
  live.oilP = lerp(live.oilP, oilPT, clamp(dt * 2, 0, 1));
  // Stronger ram cooling at higher IAS (XLS Intro slides 36–37). Preserve the existing
  // reference at cruise. The bounded heat-transfer response is illustrative.
  const ramCooling = s.air ? 0.32 * (clamp(fs.ias, 40, 165) - 120) : 0;
  const chtTarget = run ? 210 + 190 * pwr + 40 * (1 - s.eng.mix) - ramCooling * pwr : oatF;
  live.cht = lerp(live.cht, chtTarget, clamp(dt / 25, 0, 1));
  live.egt = lerp(
    live.egt,
    run ? 1150 + 260 * pwr + 220 * Math.exp(-(((s.eng.mix - 0.55) / 0.2) ** 2)) : oatF,
    clamp(dt / 4, 0, 1),
  );

  // ---------- flaps: electric motor (travel time not in the AFM; ~7°/s assumed) ----------
  const ft = FLAP_ANGLES[s.flaps.cmd];
  if (E.flapsPwr) live.flapAng += clamp(ft - live.flapAng, -7 * dt, 7 * dt);
  const detent = flapDetent(live.flapAng);
  if (detent !== s.flaps.detent) {
    up((d) => {
      d.flaps.detent = detent;
    });
    ({ s, E } = sim.getState());
  }

  // AFM 7.11: prolonged ground heating opens the thermostat, then cooling resets it.
  // The warm-up and cool-down times are illustrative. In flight the ELA models a mean duty cycle.
  const warming = !s.air && E.pitotAmps > 0;
  live.pitotWarmth = clamp(live.pitotWarmth + (warming ? dt / 30 : -dt / 20), 0, 1);
  if ((!s.pitot.thermalOpen && live.pitotWarmth === 1) || (s.pitot.thermalOpen && live.pitotWarmth === 0)) {
    up((d) => {
      d.pitot.thermalOpen = live.pitotWarmth === 1;
    });
    ({ s, E } = sim.getState());
  }

  // ---------- long-range fuel gauges: pointer migrates to 16 over 30 s (AFMS §7.10) ----------
  const gauge = (cur: number, q: number) => {
    const t = gaugeTarget(q);
    return t === 16 && cur > 16 && cur <= 24.01 && q <= 19 ? Math.max(16, Math.min(cur, 19) - (3 / 30) * dt) : t;
  }; // 19 → 16 in 30 s
  live.gaugeL = gauge(live.gaugeL, s.fuel.qL);
  live.gaugeR = gauge(live.gaugeR, s.fuel.qR);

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

  // servos drive the stick and surfaces while engaged; autotrim offloads the pitch servo (CRG 6-21)
  const f = live.fs;
  let tgt = s.ctrl;
  if (ap) {
    const pitchT = ap.pitch ?? pitchFor(f, ap.vs ?? f.vs);
    tgt = {
      pitch: clamp((pitchT - f.pitch) / 3, -1, 1) * 0.5 + clamp((pitchT - trimPitch(live.afcs.trim)) / 8, -0.3, 0.3),
      roll: clamp((ap.bank - f.roll) / 10, -1, 1) * 0.55 + f.roll / 120,
      yaw: 0,
    };
    // autotrim — not on the ground, and not with the pitch-trim servo failed (red PTRM)
    if (!f.onGround && !live.afcs.fail.trim) {
      const trimT = clamp((pitchT - 1.5) / 4, -1, 1);
      live.afcs = { ...live.afcs, trim: live.afcs.trim + clamp(trimT - live.afcs.trim, -0.06 * dt, 0.06 * dt) };
    }
  }
  const k = clamp(dt * 5, 0, 1);
  live.eff = {
    pitch: lerp(live.eff.pitch, tgt.pitch, k),
    roll: lerp(live.eff.roll, tgt.roll, k),
    yaw: lerp(live.eff.yaw, tgt.yaw, k),
  };
  live.trimRate = (live.afcs.trim - live.trimPrev) / Math.max(dt, 1e-3);
  live.trimPrev = live.afcs.trim;
}
