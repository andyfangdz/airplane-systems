/**
 * Per-frame simulation: engine start (OM p. 15–16: boost pump, pump the throttle twice, START and push), carburetor ice
 * and heat, governor and RPM/MAP, oil, fuel pressure, temperatures, the vacuum pump with the PC system, the Johnson-bar
 * gear, hand-pumped flaps, and the flight state. Continuous values go to `live`; only discrete changes go through the store.
 */
import type { Sim, Elec } from "./model";
import { stepFlight } from "@/lib/avionics/flight";
import { clamp } from "@/lib/math";
import {
  ALT_MIN_RPM,
  FLAP_MAX,
  M20C_FLIGHT,
  VAC,
  fuelAvail,
  govRpm,
  ignitionAvailable,
  live as presentationLive,
  pcEngaged,
} from "./model";
import { exchange } from "@/simulation/records";
import * as layout from "@/simulation/layout.generated";
import type { SimulationContext } from "@/lib/simulation";

/** START push hold (s): released when the engine fires, or after this. */
export const START_HOLD = 6;
/** Trim that holds level flight with the wheel centred: the stabilizer sets a pitch attitude (pilot command = 1.5° + 4° × trim). */
export const trimPitch = (trim: number) => 1.5 + trim * 4;
/** Engine power fraction 0..1 from MAP and RPM (illustrative). */
export const powerFrac = (map: number, rpm: number) => clamp(((map - 10) / 18.5) * (rpm / 2700), 0, 1);

export function stepModel(context: SimulationContext<Sim, Elec, typeof presentationLive>, dt: number) {
  const { store: sim, live } = context;
  const store = sim.getState(),
    up = store.update;
  let { s, E } = store;
  const fs = live.fs;

  // ---------- starter: START is pushed in and held; it springs back to BOTH when released (OM p. 16) ----------
  if (s.eng.key === "START") {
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
    diamond: false,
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
    pumping: E.fuelPump && avail,
    fed: avail,
    ignition: ignitionAvailable(s, E),
    induction: true,
    single: engine.key === "L" || engine.key === "R" || s.faults.magL || s.faults.magR,
    fuelHi: false,
    alternate: false,
  } satisfies Record<(typeof layout.PistonInput)[number], boolean | number>;
  exchange(
    layout.Operation.aircraftLycoming,
    [
      [layout.Piston, live],
      [layout.PistonResult, result],
      [layout.Mooney, live],
    ],
    [
      [layout.PistonInput, input],
      [
        layout.MooneyInput,
        {
          ice: engine.fail.carbIce,
          heat: engine.carbHeat,
          cooler: s.faults.oilCooler,
          vacPump: engine.fail.vacPump,
          regulator: s.faults.vacuumRegulator,
          vacReg: VAC.reg,
          gearUp: s.gear.lever === "UP",
          flapUp: s.flaps.valve === "UP",
          flapLeak: s.faults.flapLeak,
          flapMax: FLAP_MAX,
        } satisfies Record<(typeof layout.MooneyInput)[number], boolean | number>,
      ],
    ],
  );
  if (engine.running !== result.running || result.released) {
    up((d) => {
      d.eng.running = result.running;
      if (result.released && d.eng.key === "START") d.eng.key = "BOTH";
    });
    ({ s, E } = sim.getState());
  }
  const pwr = result.power;
  const run = s.eng.running;
  const altSpinning = live.rpm >= ALT_MIN_RPM;
  if (s.eng.altSpinning !== altSpinning) {
    up((d) => {
      d.eng.altSpinning = altSpinning;
    });
    ({ s, E } = sim.getState());
  }

  // ---------- flight state: pilot on the wheel, PC servos holding wings level ----------
  if (fs.onGround === s.air) live.fs = { ...fs, onGround: !s.air };
  const command = { power: pwr, bank: 0, pitch: 0 };
  const controls = {
    dt,
    active: pcEngaged(s, live),
    rollTrim: s.pc.rollTrim,
    roll: live.fs.roll,
    slip: live.fs.slip,
    trim: s.ctrl.trim,
    onGround: live.fs.onGround,
    flapAng: live.flapAng,
    gearFrac: live.gearFrac,
    running: run,
  } satisfies Record<(typeof layout.PcInput)[number], number | boolean>;
  const eff = { ...live.eff };
  exchange(
    layout.Operation.flightPc,
    [
      [layout.PcState, live],
      [layout.Surfaces, eff],
      [layout.PcCommand, command],
    ],
    [
      [layout.PcInput, controls],
      [layout.Surfaces, s.ctrl],
    ],
  );
  live.fs = stepFlight({ ...live.fs, power: command.power }, command, dt, M20C_FLIGHT);
  live.eff = eff;
}
