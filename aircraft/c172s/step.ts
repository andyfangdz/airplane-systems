/**
 * Per-frame simulation for the C172S: engine start (priming, flooding, starter), fixed-pitch RPM,
 * temperatures and pressures, vacuum and the standby gyro, fuel burn and starvation, flap motor,
 * battery state of charge (with time compression), latched annunciation timers, the GFC 700 and
 * the shared flight-state integrator. Continuous values go to `live`; discrete changes go through the store.
 */
import { navReceiverValid, stepSurfaces, stepFlight, yokeCmd, type FlightState } from "@/lib/avionics/flight";
import { gfc700Command, gfc700Engaged, gfc700Fail, gfc700Power, gfc700Tick } from "@/lib/avionics/gfc700";
import { stepNav3Soc } from "../cessna/electrical";
import { AFCS_CFG, C172_FLIGHT, ELEC_CFG, live as presentationLive, stallKias, type Elec, type Sim } from "./model";
import { exchange } from "@/simulation/records";
import * as layout from "@/simulation/layout.generated";
import type { SimulationContext } from "@/lib/simulation";

/** Flap transit rate (°/s). The POH gives no transit time; ~10 s UP → FULL is assumed. */
export const FLAP_RATE = 3;

/** Trim position → pitch attitude the airplane settles at hands-off (teaching model). */
export const trimPitch = (trim: number) => 2.8 + trim * 5;

export function stepModel(context: SimulationContext<Sim, Elec, typeof presentationLive>, dt: number) {
  const { store: sim, live } = context;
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
      [layout.Skylane, {}],
      [layout.CessnaTimers, live.timers],
      [layout.CessnaOutput, result],
    ],
    [
      [
        layout.CessnaInput,
        {
          dt,
          skylane: false,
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
          prop: 0,
          cowl: 1,
          governor: false,
          unportRisk: false,
          warnPwr: !!E.on["XF:WARN"],
          engineData: E.engineData,
          vacFail: s.vac.fail || s.vac.filterBlocked,
          jammed: s.flaps.jammed,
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

  /* ---------- flap motor (FLAPS breaker, ELECTRICAL BUS 1) ---------- */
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
  // state of charge integrates every frame in `live.soc`; the store gets it in 0.1 % steps (a slider or scenario change resyncs)
  const so = live.soc,
    el = cur.elec;
  if (el.socMain !== so.pm) so.m = so.pm = el.socMain;
  if (el.socStby !== so.ps) so.s = so.ps = el.socStby;
  const n = stepNav3Soc({ ...el, socMain: so.m, socStby: so.s }, ELEC_CFG, E, (dt * cur.warp) / 60);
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

  /* ---------- flight state + GFC 700 ---------- */
  stepAir(cur, sim.getState().E, result.power, dt, live);
}

function stepAir(s: Sim, E: Elec, P: number, dt: number, live: typeof presentationLive) {
  let fs: FlightState = {
    ...live.fs,
    onGround: s.ground,
    power: P,
    oat: s.pitot.oat,
    fail: { att: !E.ahrs, hdg: !E.ahrs, air: !E.adc },
    navValid: navReceiverValid(live.fs.navSrc, E.gia1, E.gia2),
  };
  // the flight director runs in GIA 1 and shows on the PFD; the AUTO PILOT breaker (AVIONICS BUS 2) powers only the servos, so
  // losing it leaves the FD with AFCS shown (AP and MET unavailable — CRG 117) and disconnects an engaged AP
  live.afcs = gfc700Power(live.afcs, E.fdPwr, fs.t, AFCS_CFG);
  if (live.afcs.powered && !E.afcsPwr && !live.servoLost) {
    live.servoLost = true;
    live.sysUser = !!live.afcs.fail.sys;
    live.afcs = gfc700Fail(live.afcs, { sys: true }, fs.t);
  } else if (live.servoLost && (E.afcsPwr || !live.afcs.powered)) {
    live.servoLost = false;
    live.afcs = gfc700Fail(live.afcs, { sys: live.sysUser }, fs.t);
  }
  const engaged = gfc700Engaged(live.afcs);
  const ac = engaged ? gfc700Command(live.afcs, fs, AFCS_CFG) : null;
  const pilot = yokeCmd(s.ctrl.roll, s.ctrl.pitch, trimPitch(live.afcs.trim));
  const cmd = ac ?? (live.stallDemo ? { bank: 0, vs: 0 } : pilot);
  fs = stepFlight(fs, cmd, dt, C172_FLIGHT);
  if (s.ground) fs = { ...fs, ias: 0, vs: 0, pitch: 0, roll: 0, iasDot: 0 };
  live.afcs = gfc700Tick(live.afcs, fs, AFCS_CFG);
  const servo = stepSurfaces(
    "c172s",
    dt,
    fs,
    s.ctrl,
    live.ctl,
    ac,
    live.afcs.trim,
    engaged && live.afcs.pft === "pass" && !live.afcs.fail.trim,
    { stall: stallKias(live.flapAng), warn: !s.stall.inletBlocked, stallDemo: live.stallDemo },
  );
  if (servo.trim !== live.afcs.trim) live.afcs = { ...live.afcs, trim: servo.trim };
  live.horn = servo.horn;
  live.stallDemo = servo.stallDemo;
  live.fs = servo.vs === fs.vs ? fs : { ...fs, vs: servo.vs };
  live.staticAlt = s.pitot.staticBlocked ? (live.staticAlt ?? fs.alt) : null;
}
