import { clamp } from "@/lib/math";
import { gfc700Init } from "@/lib/avionics/gfc700";
import { createSimulation, type SimulationContext } from "@/lib/simulation";
import { stepModel } from "./step";
import {
  CRUISE_TRIM,
  TO_TRIM,
  cruiseFlight,
  groundFlight,
  initialLive,
  initialSim,
  fuelPageAvailable,
  flapDetent,
  solve,
  advanceElectricalTime,
  settleResources,
  type Sim,
  type Elec,
  type ElectricalMemory,
} from "./model";

export type DA40Command =
  | { type: "scenario"; name: "cruise" | "ramp" | "pitotGround" }
  | { type: "totalizer"; key: "DEC FUEL" | "INC FUEL" | "RST FUEL" };

type Context = SimulationContext<Sim, Elec, ReturnType<typeof initialLive>>;

/** Fresh runtimes can be stepped, forked and restored without mounting this airplane's UI. */
export function createDA40Simulation() {
  return createSimulation<Sim, Elec, ReturnType<typeof initialLive>, ElectricalMemory | undefined, DA40Command>({
    id: "da40",
    initialState: () => structuredClone(initialSim),
    initialLive,
    initialMemory: () => undefined,
    solve,
    settle: settleResources,
    migrate: ({ s, live, memory }) => {
      if (s.flaps.detent === undefined) s.flaps.detent = flapDetent(live.flapAng);
      s.pitot.thermalOpen ??= false;
      s.fuel.flowSignalLost ??= false;
      live.pitotWarmth ??= 0;
      live.pending ??= initialLive().pending;
      // An older checkpoint has no pilot entry or fuel-computer history. Seed its estimate just once.
      live.totalizer ??= {
        remaining: Math.max(0, s.fuel.qL + s.fuel.qR - live.pending.qL - live.pending.qR),
        used: 0,
      };
      // The former slider represented time under a single load and assumed simultaneous emergency use.
      if (!("usedAh" in s.elec)) {
        const e = s.elec as Sim["elec"] & { tBat?: number };
        const seconds = (e.tBat ?? 0) * 60;
        e.usedAh = e.emergencyMinutes = 0;
        // Preserve a collapsed field when an old save was made after an unsuccessful ALT reset.
        const loadState = memory?.altOn === false ? { ...s, elec: { ...e, alt: false } } : s;
        advanceElectricalTime(s, solve(loadState, memory), seconds);
        delete e.tBat;
      }
      s.gear.held ??= { L: s.gear.park ? 0.6 : 0, R: s.gear.park ? 0.6 : 0 };
    },
    memoryFrom: (E) => ({ altOn: E.altOn }),
    step: stepModel,
    command: (context, command) => {
      if (command.type === "scenario") return commands(context).scenarios[command.name]();
      const { s, E } = context.store.getState();
      if (!fuelPageAvailable(s, E)) return;
      const totalizer = context.live.totalizer;
      if (command.key === "RST FUEL") {
        totalizer.remaining = 50;
        totalizer.used = 0;
      } else {
        totalizer.remaining = clamp(totalizer.remaining + (command.key === "INC FUEL" ? 1 : -1), 0, 50);
      }
    },
  });
}

function commands(context: Context) {
  const { store, live } = context;

  const fresh = (): Sim => structuredClone(initialSim);

  /** Normal cruise at 4,500 ft: everything on and working (the initial state). */
  function scenarioCruise() {
    store.getState().update((d) => {
      const f = fresh();
      Object.assign(d, { ...f, fuel: { ...f.fuel, qL: d.fuel.qL, qR: d.fuel.qR } });
    });
    // The cruise preset carries the current tanks and the pilot’s totalizer entry forward.
    Object.assign(live, { ...initialLive(), totalizer: live.totalizer });
    live.fs = cruiseFlight();
    live.afcs = { ...gfc700Init(), trim: CRUISE_TRIM };
    live.afcsDerived = "";
    live.afcsUser = {};
    Object.assign(live, {
      trimPrev: CRUISE_TRIM,
      rpm: 2400,
      map: 23.5,
      ff: 9.4,
      fuelP: 27,
      oilP: 78,
      oilT: 188,
      cht: 345,
      egt: 1360,
      flapAng: 0,
      prime: 0,
      fireT: -1,
      oilLoss: 0,
    });
  }

  /**
   * Cold and dark on the ramp, set up for "Before starting engine" (AFMS pp. 38–39): parking brake set, rear door closed and
   * locked, front canopy in position 2 (cooling gap), throttle IDLE, mixture LEAN, RPM HIGH, avionics master and ESS BUS OFF.
   */
  function scenarioRamp() {
    Object.assign(live, initialLive());
    live.fs = groundFlight();
    live.afcs = { ...gfc700Init(), trim: TO_TRIM };
    live.afcsDerived = "";
    live.afcsUser = {};
    Object.assign(live, {
      trimPrev: TO_TRIM,
      rpm: 0,
      map: 29.7,
      ff: 0,
      fuelP: 0,
      oilP: 0,
      oilT: 43,
      cht: 43,
      egt: 43,
      flapAng: 0,
      prime: 0,
      fireT: -1,
      oilLoss: 0,
      crankT: 0,
    });
    store.getState().update((d) => {
      const f = fresh();
      Object.assign(d, f);
      d.air = false;
      d.eng = { ...f.eng, running: false, key: "OFF", throttle: 0, rpmLever: 1, mix: 0 };
      d.elec = { ...f.elec, bat: false, alt: false, avMaster: false, essBus: false };
      d.lights = { ...f.lights, position: false, strobe: false };
      d.pitot.heat = false;
      d.fuel = { ...d.fuel, sel: d.fuel.qL >= d.fuel.qR ? "L" : "R", pump: false };
      d.env = { heat: 0, dist: 0.5, window: false, extraVents: true };
      d.stall.ias = 0;
      d.gear.park = true;
      d.gear.held = { L: 1, R: 1 };
      d.doors = { canopy: "GAP", rear: true };
    });
  }

  function pitotGround() {
    scenarioRamp();
    store.getState().update((s) => {
      s.elec.bat = true;
      s.pitot.heat = true;
    });
  }

  return { scenarios: { cruise: scenarioCruise, ramp: scenarioRamp, pitotGround } };
}
