/**
 * Per-frame simulation: engine start/stop and RPM, flap motor, CAPS clock, time above 12,500 ft for the oxygen CAS.
 * Writes continuous values to `live`; only discrete changes go through the store.
 */
import type { Sim, Elec } from "./model";
import {
  FLAP_DEG,
  OXY_RQD_MIN,
  OXY_FT,
  expireIce,
  fuelAvail,
  live as presentationLive,
  GOV_RPM,
  rpmWarning,
  liftHeatDuty,
} from "./model";
import { exchange } from "@/simulation/records";
import * as layout from "@/simulation/layout.generated";
import type { SimulationContext } from "@/lib/simulation";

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
    available: fuelAvail(s),
    priming: false,
    primeNeeded: 0,
    chargeSeconds: 0,
    turbo: true,
    govFail: g.govFail,
    govRpm: GOV_RPM,
    target: FLAP_DEG[s.flaps.cmd],
  } satisfies Record<(typeof layout.CirrusInput)[number], boolean | number>;
  exchange(
    layout.Operation.aircraftCirrus,
    [
      [layout.Cirrus, live],
      [layout.CirrusStart, {}],
      [layout.CirrusOutput, out],
      [layout.CirrusTimers, live],
      [layout.CirrusDoors, live.doors],
      [layout.CirrusWarning, live.rpmHi],
    ],
    [
      [layout.CirrusInput, input],
      [
        layout.CirrusExtra,
        {
          L: s.doors.L === "open",
          R: s.doors.R === "open",
          bag: s.doors.bag === "open",
          groundHeat: s.stall.onGround && liftHeatDuty(s, E) > 0,
          ice: s.equip.fiki && s.ice.on,
          maxT: s.ice.maxT,
          ws: s.ice.ws,
          eisPwr: E.eisPwr,
          stored: s.oxy.above12k5Min,
          paFt: s.paFt,
          caution: OXY_FT.rqdCaution,
          required: OXY_RQD_MIN,
        },
      ],
    ],
  );
  const ice = expireIce(s.ice, live.iceMaxRun, live.iceWsRun);
  if (ice.maxT !== s.ice.maxT || ice.ws !== s.ice.ws || (s.avx.backup && s.ice.sel !== "AUTO"))
    update((d) => {
      d.ice = expireIce(d.ice, live.iceMaxRun, live.iceWsRun);
      if (d.avx.backup) d.ice.sel = "AUTO";
    });

  // ignition key START is spring-loaded: cranks while held, then returns to BOTH
  if (g.running !== out.running)
    update((d) => {
      d.eng.running = out.running;
    });
  if (out.releaseKey)
    update((d) => {
      d.eng.key = "BOTH";
    });
  const warn = rpmWarning(live.rpmHi.t2560, live.rpmHi.t2580);
  if (warn !== s.eng.rpmWarn)
    update((d) => {
      d.eng.rpmWarn = warn;
    });
  if (live.above12k5Written !== s.oxy.above12k5Min)
    update((d) => {
      d.oxy.above12k5Min = live.above12k5Written;
    });
}
