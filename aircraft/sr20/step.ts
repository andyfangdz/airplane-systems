/**
 * Per-frame simulation: engine start/stop and RPM, flap motor, CAPS clock, fuel burn and the flight state (flight.ts).
 * Writes continuous values to `live`; only discrete changes go through the store.
 */
import type { Sim, Elec } from "./model";
import { clamp, lerp } from "@/lib/math";
import { OVERSPEED_DELAY, STALL_WARN_AOA, flapsOverspeed, flownAoa, stepCanopy, stepSR20Flight } from "./flight";
import {
  CANOPY_T,
  GOVERNING_LEVER,
  fuelAvail,
  governorTarget,
  inductionAvailable,
  live as presentationLive,
  powerNow,
  readyToFire,
} from "./model";
import type { SimulationContext } from "@/lib/simulation";

/** Run time on the starting charge before the mixture must come up. Illustrative: the POH gives no figure. */
const START_CHARGE = 6;

export function stepModel(context: SimulationContext<Sim, Elec, typeof presentationLive>, dt: number) {
  const { store: sim, live } = context;
  const { s, E, update } = sim.getState();
  const g = s.eng;

  // Priming: pump on and mixture out of CUTOFF with the engine stopped (POH 4-11 steps 8-10)
  if (!g.running && s.fuel.boost && E.boostPwr && fuelAvail(s) && g.mix > 0.05)
    live.prime = Math.min(5, live.prime + dt);

  // ignition key START is spring-loaded: cranks while held, then returns to BOTH
  if (g.key === "START") {
    live.startTimer -= dt;
    if (E.starterPwr && !g.running) {
      live.crankT += dt;
      if (live.crankT > 1.3 && fuelAvail(s) && inductionAvailable(s) && readyToFire(s, live.prime)) {
        live.prime = 0;
        live.startCharge = START_CHARGE;
        update((d) => {
          d.eng.running = true;
          d.eng.cold = false;
        });
      }
    }
    if (live.startTimer <= 0) {
      live.crankT = 0;
      update((d) => {
        d.eng.key = "BOTH";
      });
    }
  }
  const cur = sim.getState().s;
  // It fires with the mixture in CUTOFF and needs it advanced to RICH to keep going (POH 4-11 steps 10-12)
  if (cur.eng.running) live.startCharge = cur.eng.mix > 0.05 ? 0 : Math.max(0, live.startCharge - dt);
  if (cur.eng.running && (cur.eng.key === "OFF" || (cur.eng.mix <= 0.05 && live.startCharge === 0)))
    update((d) => {
      d.eng.running = false;
    });
  // Delay illustrates loss of supply; it is not a measured aircraft flameout time.
  if (cur.eng.running && (!fuelAvail(cur) || !inductionAvailable(cur))) {
    live.starve += dt;
    if (live.starve > 3) {
      live.starve = 0;
      update((d) => {
        d.eng.running = false;
      });
    }
  } else live.starve = 0;

  // RPM: POH governor schedule — 2,500 from idle through cruise, 2,700 at full power
  const now = sim.getState();
  let target = 0;
  if (now.s.eng.running) {
    const L = now.s.eng.lever;
    target = L < GOVERNING_LEVER ? 700 + (L / GOVERNING_LEVER) * 1750 : governorTarget(L);
    if (now.s.eng.key === "L" || now.s.eng.key === "R") target -= 60;
  } else if (now.s.eng.key === "START" && now.E.starterPwr) target = 260;
  live.rpm = lerp(live.rpm, target, clamp(dt * (target > live.rpm ? 2.2 : 1.1), 0, 1));
  if (live.rpm < 3) live.rpm = 0;

  // flap motor: ~4°/s, only with FLAPS power
  const tgt = now.s.flaps.cmd * 0.32;
  if (now.E.flapsPwr && Math.abs(live.flapAng - tgt) > 0.01)
    live.flapAng += Math.sign(tgt - live.flapAng) * Math.min(Math.abs(tgt - live.flapAng), 4 * dt);

  // CAPS clock
  if (live.capsPlaying) {
    live.capsT = Math.min(16, live.capsT + dt);
    if (live.capsT >= 16) live.capsPlaying = false;
  }

  stepFlightState(context, dt);
}

/** Power, fuel burn, airspeed and altitude, and the alerts that follow from them. */
function stepFlightState({ store, live }: SimulationContext<Sim, Elec, typeof presentationLive>, dt: number) {
  const { s, E, update } = store.getState();
  const flap = live.flapAng / 32,
    { pct, ff } = powerNow(s, live.rpm, live.fs.alt);

  live.burn += (ff / 3600) * dt;
  if (live.burn > 0.05 && s.fuel.sel !== "OFF") {
    const tank = s.fuel.sel === "L" ? "qL" : "qR",
      gal = live.burn;
    live.burn = 0;
    update((d) => {
      d.fuel[tank] = Math.max(0, d.fuel[tank] - gal);
    });
  }

  if (live.capsT < 0) {
    const input = { pitch: s.ctrl.pitch, roll: s.ctrl.roll, aoa: s.stall.aoa };
    live.fs = stepSR20Flight(live.fs, input, { pct, alt: live.fs.alt, oat: s.pitot.oat, flap }, dt);
  } else if (live.capsT >= CANOPY_T && (live.capsPlaying || live.capsT >= 16)) live.fs = stepCanopy(live.fs, dt);
  // before the canopy fills, and while the timeline is paused, the picture holds

  const fs = live.fs,
    flying = !fs.onGround && live.capsT < 0;
  // airspeed reaches the alerting system from a powered ADAHRS
  live.flapsOverT = flying && (E.ahrs1 || E.ahrs2) && flapsOverspeed(fs.ias, flap) ? live.flapsOverT + dt : 0;
  const ann = {
    stall: flying && flownAoa(live) >= STALL_WARN_AOA,
    flapsOverspeed: live.flapsOverT >= OVERSPEED_DELAY,
  };
  const was = store.getState().s.ann;
  if (ann.stall !== was.stall || ann.flapsOverspeed !== was.flapsOverspeed)
    update((d) => {
      d.ann = ann;
    });
}
