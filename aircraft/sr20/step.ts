/**
 * Per-frame simulation: engine start/stop and RPM, flap motor, CAPS clock, fuel burn and the flight state (flight.ts).
 * Writes continuous values to `live`; only discrete changes go through the store.
 */
import type { Sim, Elec } from "./model";
import { OVERSPEED_DELAY, STALL_WARN_AOA, flapsOverspeed, flownAoa, stepCanopy, stepSR20Flight } from "./flight";
import { CANOPY_T, PRIME_SECONDS, fuelAvail, inductionAvailable, live as presentationLive, powerNow } from "./model";
import { exchange } from "@/simulation/records";
import * as layout from "@/simulation/layout.generated";
import type { SimulationContext } from "@/lib/simulation";

/** Run time on the starting charge before the mixture must come up. Illustrative: the POH gives no figure. */
const START_CHARGE = 6;

export function stepModel(context: SimulationContext<Sim, Elec, typeof presentationLive>, dt: number) {
  const { store: sim, live } = context;
  const { s, E, update } = sim.getState();
  const g = s.eng;

  const out = { running: g.running, releaseKey: false };
  const input = {
    dt,
    start: g.key === "START",
    off: g.key === "OFF",
    single: g.key === "L" || g.key === "R",
    starterPwr: E.starterPwr,
    mix: g.mix,
    lever: g.lever,
    flapsPwr: E.flapsPwr,
    available: fuelAvail(s) && inductionAvailable(s),
    priming: s.fuel.boost && E.boostPwr && fuelAvail(s),
    primeNeeded: g.cold ? PRIME_SECONDS : 0,
    chargeSeconds: START_CHARGE,
    turbo: false,
    govFail: false,
    govRpm: 2500,
    target: s.flaps.cmd * 0.32,
  } satisfies Record<(typeof layout.CirrusInput)[number], boolean | number>;
  exchange(
    layout.Operation.aircraftCirrus,
    [
      [layout.Cirrus, live],
      [layout.CirrusStart, live],
      [layout.CirrusOutput, out],
      [layout.CirrusTimers, {}],
      [layout.CirrusDoors, {}],
      [layout.CirrusWarning, {}],
    ],
    [[layout.CirrusInput, input]],
  );
  if (g.running !== out.running)
    update((d) => {
      d.eng.running = out.running;
      if (out.running) d.eng.cold = false;
    });
  if (out.releaseKey)
    update((d) => {
      d.eng.key = "BOTH";
    });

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
