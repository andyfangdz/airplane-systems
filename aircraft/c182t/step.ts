/**
 * Per-frame simulation for the C182T: engine start (priming with the aux pump, flooding, starter), manifold pressure and the
 * constant-speed propeller governor, temperatures and pressures with the cowl flaps, vacuum and the standby gyro, fuel burn,
 * unporting and starvation, flap motor, battery state of charge (with time compression), latched annunciation timers, the
 * KAP 140 and the shared flight-state integrator. Continuous values go to `live`; discrete changes go through the store.
 */
import { navReceiverValid, stepSurfaces, stepFlight, yokeCmd, type FlightState } from "@/lib/avionics/flight";
import { kap140Command, kap140Power, kap140Tick } from "@/lib/avionics/kap140";
import { indicated } from "./indications";
import { stepNav3Soc } from "../cessna/electrical";
import { C182_FLIGHT, eisExceedance, elecCfg, live as presentationLive, stallKias, type Elec, type Sim } from "./model";
import { exchange } from "@/simulation/records";
import * as layout from "@/simulation/layout.generated";
import type { SimulationContext } from "@/lib/simulation";
import { BRS_END } from "./brs";

/** Flap transit rate (°/s). The POH gives no transit time; ≈ 12 s from UP to FULL (38°) is assumed. */
export const FLAP_RATE = 3.2;
/** A quarter tank of usable fuel (43.5 gal per tank): below it, prolonged uncoordinated flight on that tank is prohibited (POH 2-14). */
export const QUARTER_TANK = 43.5 / 4;

/** Trim position → pitch attitude the airplane settles at hands-off (teaching model). */
export const trimPitch = (trim: number) => 2.5 + trim * 5;

/** Selected tank(s) uncovered by a prolonged slip: ¼ tank or less on LEFT/RIGHT, or one tank dry on BOTH (POH 2-14, 7-39, 7-44). */
export function unportRisk(s: Sim) {
  const f = s.fuel;
  if (!f.slip || s.ground) return false;
  if (f.sel === "LEFT") return f.qL <= QUARTER_TANK;
  if (f.sel === "RIGHT") return f.qR <= QUARTER_TANK;
  if (f.sel === "BOTH") return f.qL <= 0.02 || f.qR <= 0.02;
  return false;
}

export function stepModel(context: SimulationContext<Sim, Elec, typeof presentationLive>, dt: number) {
  const { store: sim, live } = context;
  if (live.propCycleRemaining > 0) {
    live.propCycleRemaining = Math.max(0, live.propCycleRemaining - dt);
    if (live.propCycleRemaining <= 1e-9) {
      live.propCycleRemaining = 0;
      sim.getState().update((s) => {
        s.eng.prop = 1;
      });
    }
  }
  // BRS deployment clock (optional STC installation): runs from the handle pull to the end of the modelled timeline
  if (live.brsPlaying) {
    live.brsT = Math.min(BRS_END, live.brsT + dt);
    if (live.brsT >= BRS_END) live.brsPlaying = false;
  }
  const store = sim.getState(),
    up = store.update;
  const { s, E } = store;
  const g = s.eng;
  const both = g.mags === "BOTH" || g.mags === "START";
  const result = { running: g.running, flooded: g.flooded, rpm: g.rpm, power: 0, burnL: 0, burnR: 0, moving: false };
  exchange(
    layout.Operation.aircraftCessna,
    [
      [layout.Cessna, live],
      [layout.Skylane, live],
      [layout.CessnaTimers, live.timers],
      [layout.CessnaOutput, result],
    ],
    [
      [
        layout.CessnaInput,
        {
          dt,
          skylane: true,
          ground: s.ground,
          alt: live.fs.alt,
          ias: live.fs.ias,
          oat: s.pitot.oat,
          throttle: g.throttle,
          mix: g.mix,
          filter: g.filter,
          oil: g.fail.oil,
          edp: g.fail.edp,
          start: g.mags === "START",
          magL: (both || g.mags === "L") && !g.fail.magL,
          magR: (both || g.mags === "R") && !g.fail.magR,
          starterPwr: E.starterPwr,
          fuelOk: E.fuelOk,
          fuelPumpOn: E.fuelPumpOn,
          prop: g.prop,
          cowl: g.cowl,
          governor: g.fail.gov,
          unportRisk: unportRisk(s),
          warnPwr: E.warnPwr,
          engineData: E.gea,
          vacFail: s.vac.fail,
          jammed: false,
          qL: s.fuel.qL,
          qR: s.fuel.qR,
          left: s.fuel.sel === "LEFT",
          right: s.fuel.sel === "RIGHT",
          sBatt: E.sBatt,
          flapCmd: s.flaps.cmd,
          flapsPwr: E.flapsPwr,
          flapRate: FLAP_RATE,
          test: s.elec.stby === "TEST",
          coLeak: s.env.coLeak,
          heat: s.env.heat,
          air: s.env.air,
          vents: s.env.vents,
        } satisfies Record<(typeof layout.CessnaInput)[number], number | boolean>,
      ],
    ],
  );
  if (result.flooded !== g.flooded)
    up((d) => {
      d.eng.flooded = result.flooded;
    });
  if (result.running !== g.running)
    up((d) => {
      d.eng.running = result.running;
    });
  const cur = sim.getState().s;
  if (result.rpm !== cur.eng.rpm)
    up((d) => {
      d.eng.rpm = result.rpm;
    });
  const ex = eisExceedance(E, live);
  if (ex && !live.eisEx && cur.avx.eisPage === "SYSTEM")
    up((d) => {
      d.avx.eisPage = "ENGINE";
    });
  live.eisEx = ex;
  if (result.burnL || result.burnR)
    up((d) => {
      d.fuel.qL = Math.max(0, d.fuel.qL - result.burnL);
      d.fuel.qR = Math.max(0, d.fuel.qR - result.burnR);
    });
  const t = live.timers;
  const ann = { lowFuelL: t.lowL > 60, lowFuelR: t.lowR > 60, stbyBatt: t.stby > 10 };
  if (ann.lowFuelL !== cur.ann.lowFuelL || ann.lowFuelR !== cur.ann.lowFuelR || ann.stbyBatt !== cur.ann.stbyBatt)
    up((d) => {
      d.ann = ann;
    });

  /* ---------- flap motor (FLAPS 10 A, ELECTRICAL BUS 1) ---------- */
  const moving = result.moving;
  if (moving !== cur.flaps.moving)
    up((d) => {
      d.flaps.moving = moving;
    });

  /* ---------- electrical: ACU over-voltage trip, battery state of charge ---------- */
  if (E.acuTrip && !cur.elec.cb["XF:ALT FIELD"])
    up((d) => {
      d.elec.cb["XF:ALT FIELD"] = true;
    });
  const so = live.soc,
    el = cur.elec;
  if (el.socMain !== so.pm) so.m = so.pm = el.socMain;
  if (el.socStby !== so.ps) so.s = so.ps = el.socStby;
  const n = stepNav3Soc({ ...el, socMain: so.m, socStby: so.s }, elecCfg(cur), E, (dt * cur.warp) / 60);
  so.m = n.socMain;
  so.s = n.socStby;
  if (
    Math.abs(so.m - el.socMain) > 0.001 ||
    Math.abs(so.s - el.socStby) > 0.001 ||
    (so.m === 0) !== (el.socMain === 0) ||
    (so.s === 0) !== (el.socStby === 0)
  ) {
    so.pm = so.m;
    so.ps = so.s;
    up((d) => {
      d.elec.socMain = so.m;
      d.elec.socStby = so.s;
    });
  }
  const env = cur.env;
  if (env.coAck && live.coPpm < 50)
    up((d) => {
      d.env.coAck = false;
    });

  /* ---------- flight state + KAP 140 ---------- */
  stepAir(cur, sim.getState().E, result.power, dt, live);
}

/**
 * The flight state as the KAP 140 sees it. It gets NAV, HDG and roll steering from the G1000 through GIA #2 (Fig S3-1). ROL uses its
 * own DC turn coordinator; VS and ALT have direct static plumbing (MM 34-11-00 Fig. 201 Sheet 2), independent of the GDC 74A; the encoder's gray-code
 * altitude feeds only the alerter and preselect (S3-19 item 5). Its "attitude" failure is the turn coordinator, not the AHRS; with the
 * AHRS or GIA #2 lost it works in ROL only (S3-19; POH 3-26 instead says only HDG is lost — the supplement is modelled).
 */
export const kapView = (
  s: Sim,
  E: Elec,
  f: FlightState,
  sample: typeof presentationLive = presentationLive,
): FlightState => {
  // MM 34-11-00 Fig. 201 Sheet 2 shows a direct static branch. Electronic ADC failure
  // cannot remove it; a blocked external static source does freeze pressure-derived altitude/VS.
  const pressure = indicated(s, f, sample);
  return {
    ...f,
    alt: pressure.alt,
    vs: pressure.vs,
    fail: { ...f.fail, att: s.avx.tcFail, air: false },
    navValid: f.navValid && E.gia2 && E.ahrs,
  };
};

function stepAir(s: Sim, E: Elec, P: number, dt: number, live: typeof presentationLive) {
  let fs: FlightState = {
    ...live.fs,
    onGround: s.ground,
    power: P,
    oat: s.pitot.oat,
    fail: { att: !E.ahrs, hdg: !E.ahrs, air: !E.adc },
    navValid: navReceiverValid(live.fs.navSrc, E.gia1, E.gia2),
  };
  const kfs = (f: FlightState) => kapView(s, E, f, live);
  // engaged when the AUTO PILOT breaker or AVIONICS BUS 2 drops: the computer goes dark, but the disconnect horn is on WARN (S3-10)
  if (live.kap.ap && !E.kapPwr) live.discTone = fs.t + 2;
  live.kap = kap140Power(live.kap, E.kapPwr, fs.t);
  // no heading signal (AHRS or GIA #2 lost): HDG can't work — it flashes and the pilot selects ROL (S3-18, S3-19)
  if (live.kap.ap && live.kap.lat === "HDG" && (!E.ahrs || !E.gia2))
    live.kap = { ...live.kap, lat: "ROL", lostLat: "HDG" };
  const engaged = live.kap.ap;
  const ac = engaged ? kap140Command(live.kap, kfs(fs)) : null;
  const pilot = yokeCmd(s.ctrl.roll, s.ctrl.pitch, trimPitch(live.kap.trim));
  const cmd = ac ?? (live.stallDemo ? { bank: 0, vs: 0 } : pilot);
  fs = stepFlight(fs, cmd, dt, C182_FLIGHT);
  if (s.ground) fs = { ...fs, ias: 0, vs: 0, pitch: 0, roll: 0, iasDot: 0 };
  live.kap = kap140Tick(live.kap, kfs(fs), dt);
  // voice messages through the audio panel (S3-16): trim running > 5 s (repeats every 5 s), out of trim ≈ 20 s
  const tm = live.timers;
  tm.trimRun = live.kap.pt ? tm.trimRun + dt : 0;
  tm.outOfTrim = live.kap.pt ? tm.outOfTrim + dt : Math.max(0, tm.outOfTrim - dt * 2);
  if (E.audio && tm.trimRun > 5 && fs.t - live.voiceT > 5) {
    live.voice = "TRIM IN MOTION";
    live.voiceT = fs.t;
  }
  if (E.audio && tm.outOfTrim > 20 && fs.t - live.voiceT > 5) {
    live.voice = "CHECK PITCH TRIM";
    live.voiceT = fs.t;
  }
  const servo = stepSurfaces("c182t", dt, fs, s.ctrl, live.ctl, ac, live.kap.trim, false, {
    stall: stallKias(live.flapAng),
    warn: E.warnPwr && !s.stall.vaneStuck,
    stallDemo: live.stallDemo,
  });
  live.horn = servo.horn;
  live.stallDemo = servo.stallDemo;
  live.fs = servo.vs === fs.vs ? fs : { ...fs, vs: servo.vs };
  live.staticAlt = s.pitot.staticBlocked ? (live.staticAlt ?? fs.alt) : null;
}
