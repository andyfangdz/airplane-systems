// Bundled into a single, local JavaScriptCore program. Only model inputs and numeric/text
// snapshots cross the boundary. There is no JavaScript renderer or remote code loader.
import { instruments, distribution, glassInputs, pitotDisplay } from "./instruments";
import { drawFaces } from "./cockpit";

export { faceList } from "./cockpit";
import { createSR20Simulation } from "@/aircraft/sr20/simulation";
import { createSR22TSimulation, OXY_SCENARIOS } from "@/aircraft/sr22t/simulation";
import { createC172Simulation } from "@/aircraft/c172s/simulation";
import { createC182Simulation } from "@/aircraft/c182t/simulation";
import { createDA40Simulation } from "@/aircraft/da40/simulation";
import { createM20CSimulation } from "@/aircraft/m20c/simulation";
import {
  casMessages as sr20Alerts,
  BUSES as sr20Buses,
  PRIME_SECONDS,
  powerNow,
  readyToFire,
} from "@/aircraft/sr20/model";
import { flownAoa, tasFrom } from "@/aircraft/sr20/flight";
import { casMessages as sr22Alerts, busTable } from "@/aircraft/sr22t/model";
import { annunciations as c172Alerts, BREAKERS as c172Breakers } from "@/aircraft/c172s/model";
import { annunciations as c182Alerts, BREAKERS as c182Breakers } from "@/aircraft/c182t/model";
import { annunciations as daAlerts, BUSES as daBuses } from "@/aircraft/da40/model";
import { warnings as mooneyAlerts, SWITCH_CB, PUSH_CB } from "@/aircraft/m20c/model";
import { cbKey, PULLABLE } from "@/aircraft/cessna/electrical";
import * as cylinder from "@/engines/components/piston-cylinder/model";
import { GOVERNOR } from "@/engines/components/governor/spec";
import * as gov from "@/engines/components/governor/model";
import { PITOT_STATIC } from "@/engines/components/pitot-static/spec";
import * as pitot from "@/engines/components/pitot-static/model";
import { dipFor, firing } from "@/engines/components/surefly/model";
import { sample, T_START, T_END, MOMENTS } from "@/fdr/c5-diego-garcia/model";
import { makePattern, PHASES } from "@/maneuvers/eights-on-pylons";

// JSContext lacks DOM globals. Model state contains plain records, arrays and numbers
// including unbounded timers, so JSON is not a valid way to clone it.
function clone(x) {
  if (Array.isArray(x)) return x.map(clone);
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)]));
  return x;
}
globalThis.structuredClone ??= clone;
// The SR22T factory accepts URL options on the web. Native starts with its default equipment.
globalThis.URLSearchParams ??= class {
  get() {
    return null;
  }
};

const fleet = {
  sr20: [createSR20Simulation, sr20Alerts],
  sr22t: [createSR22TSimulation, sr22Alerts],
  c172s: [createC172Simulation, c172Alerts],
  c182t: [createC182Simulation, c182Alerts],
  da40: [createDA40Simulation, daAlerts],
  m20c: [createM20CSimulation, mooneyAlerts],
};
// What each airplane shows on its panel, and the last faces sent to the native view.
const cockpits = new Map(),
  drawn = new Map();
const ignition = ["OFF", "R", "L", "BOTH", "START"];
const flapStops = {
  sr20: [0, 50, 100],
  sr22t: [0, 50, 100],
  da40: [0, 1, 2],
  c172s: [0, 10, 20, 30],
  c182t: [0, 10, 20, 38],
};
const presets = {
  sr20: ["cruise", "ground"],
  c172s: ["coldDark", "runUp", "cruise"],
  c182t: ["coldDark", "runUp", "cruise"],
  da40: ["ramp", "cruise", "pitotGround"],
  m20c: ["ramp", "cruise"],
};
const labels = {
  ground: "On the ground",
  coldDark: "Cold and dark",
  runUp: "Run-up",
  cruise: "Cruise",
  ramp: "Ramp",
  pitotGround: "Pitot heat on ground",
};
function breakers(id, s) {
  if (s.elec.cb)
    return (id === "c172s" ? c172Breakers : c182Breakers)
      .filter((b) => PULLABLE[b.bus])
      .map((b) => [cbKey(b), b.label + " · " + b.bus]);
  if (id === "m20c") return [...SWITCH_CB.map((b) => [b.label, b.label]), ...PUSH_CB.map(([k]) => [k, k])];
  const buses = id === "sr20" ? sr20Buses : id === "da40" ? daBuses : busTable(s.equip);
  return buses.flatMap(([, bus, , loads]) => loads.map(([k]) => [k, k + " · " + bus]));
}
/** Flight and engine readings that follow the SR20's flight state (aircraft/sr20/flight.ts). */
function sr20Readings(system, s, live, read) {
  const { fs, rpm } = live;
  if (["overview", "avionics", "pitot", "flaps"].includes(system)) {
    read("Airspeed", fs.onGround ? "On the ground" : fs.ias, " KIAS");
    if (system === "avionics") read("True airspeed", tasFrom(fs.ias, fs.alt, fs.oat, live.flapAng / 32), " KTAS");
    if (system === "pitot") read("Angle of attack", fs.onGround ? null : flownAoa(live), "°", 1);
    if (system !== "flaps") read("Altitude", fs.alt, " ft");
  }
  if (["overview", "avionics", "engine", "propeller"].includes(system)) {
    const { pct, ff } = powerNow(s, rpm, fs.alt);
    read("Power", pct, "%");
    read("Fuel flow", ff, " GPH", 1);
  }
  if (system === "engine" && !s.eng.running)
    read(
      "Prime",
      !s.eng.cold
        ? "Not needed, warm"
        : readyToFire(s, live.prime)
          ? "Primed"
          : live.prime.toFixed(0) + " of " + PRIME_SECONDS + " s",
    );
}
function aircraft(id) {
  const [create, alerts] = fleet[id];
  const sim = create(),
    { live, store } = sim;
  let spin = 0;

  const cessna = !!store.getState().s.elec.cb;
  cockpits.set(id, () => {
    const { s, E } = store.getState();
    return { live, s, E, glass: glassInputs(id, s, E, live, sim.time) };
  });
  return (dt, system, ui) => {
    sim.advance(dt);
    const { s, E, update } = store.getState();
    const { control, read, motion, action } = ui;
    ui.alerts = !(id === "m20c" ? E.bus > 0 : E.pfd || E.mfd)
      ? []
      : id === "c182t"
        ? alerts(s, E, true, live)
        : alerts(s, E, live);
    const edit = (path, label, options, section) => {
      const keys = path.split("."),
        key = keys.pop();
      const parent = (state) => keys.reduce((x, k) => x?.[k], state);
      const value = parent(s)?.[key];
      if (value === undefined) return;
      control(
        path,
        label,
        value,
        (next) => {
          if (next === "START" && "startTimer" in live) live.startTimer = cessna ? 0 : id.startsWith("sr") ? 1.8 : 6;
          update((draft) => {
            parent(draft)[key] = next;
            if (cessna && path === "elec.bat" && !next) draft.elec.alt = false;
            if (cessna && path === "elec.alt" && next) draft.elec.bat = true;
            if (path === "gear.lever") draft.gear.latch = false;
          });
        },
        options,
        section,
      );
    };
    const switches = (list, section) => {
      for (const [p, name] of Object.entries(list)) edit(p, name, undefined, section);
    };
    if (system === "electrical") ui.buses = distribution(id, s, E);
    instruments(id, system, s, E, live, ui, sim.time);
    if (system === "avionics") {
      edit("avx.eisPage", "EIS page", ["ENGINE", "SYSTEM"], "Avionics");
      switches(
        {
          "avx.fail.adahrs1": "ADAHRS 1",
          "avx.fail.adahrs2": "ADAHRS 2",
          "avx.fail.mag1": "MAG 1",
          "avx.fail.mag2": "MAG 2",
        },
        "Failures",
      );
    }
    if (id === "sr20") {
      motion.equipment = +s.avx.dualAdahrs;
      if (system === "avionics") {
        edit("avx.dualAdahrs", "Second ADAHRS fitted", undefined, "Equipment");
        edit("avx.ahrs1Fail", "ADAHRS 1", undefined, "Failures");
        if (s.avx.dualAdahrs) edit("avx.ahrs2Fail", "ADAHRS 2", undefined, "Failures");
        read("ADAHRS 1", E.ahrs1);
        if (s.avx.dualAdahrs) read("ADAHRS 2", E.ahrs2);
      }
      // Pilot inputs and readings from the SR20 panels on the web.
      if (system === "engine" && !s.eng.running)
        control("eng.cold", "Cold engine", s.eng.cold, (cold) => {
          live.prime = 0;
          update((d) => {
            d.eng.cold = cold;
          });
        });
      if (system === "pitot") {
        const hold = (aoa) =>
          update((d) => {
            d.stall.aoa = aoa;
          });
        const aoa = Math.min(18, Math.max(0, s.stall.aoa ?? flownAoa(live)));
        control("stall.aoa", "Hold angle of attack (°)", aoa, hold, { max: 18 }, "Stall warning");
        action("levelOff", "Release and fly level", () => hold(null), "Stall warning");
        edit("stall.fault", "Stall inlet blocked", undefined, "Failures");
      }
    }
    if (id === "da40") {
      motion.equipment = +s.env.extraVents;
      if (system === "environment") edit("env.extraVents", "Additional vents", undefined, "Equipment");
    }
    if (id === "c182t") {
      motion.equipment = +s.brs.installed;
      if (system === "brs") edit("brs.installed", "BRS-182 fitted", undefined, "Equipment");
      if (system === "electrical") edit("altAmps", "Alternator (A)", [60, 95], "Equipment");
    }
    if (id === "sr22t") {
      motion.equipment = +s.equip.fiki;
      if (["overview", "ice"].includes(system))
        edit("equip.fiki", "FIKI ice protection installed", undefined, "Equipment");
      if (system === "ice" && !s.equip.fiki) ui.note = "Not installed on this configuration";
    }
    if (["overview", "engine", "electrical", id === "sr20" ? "avionics" : "autopilot"].includes(system)) {
      for (const name of presets[id] ?? [])
        action(name, labels[name], () => sim.dispatch({ type: "scenario", name }), "Start from");
    }
    if (["overview", "engine", "propeller"].includes(system)) {
      edit("eng.key", "Ignition", id === "da40" ? ["OFF", "L", "R", "BOTH", "START"] : ignition);
      edit("eng.mags", "Magnetos", ignition);
      edit("eng.lever", "Power");
      edit("eng.throttle", "Throttle");
      edit("eng.mix", "Mixture");
      edit("eng.prop", "Propeller");
      edit("eng.rpmLever", "RPM lever");
      edit("eng.carbHeat", "Carburetor heat");
      edit("eng.altAir", "Alternate air");
      if (id === "m20c") action("prime", "Prime throttle", () => sim.dispatch({ type: "primeThrottle" }));
      switches(
        {
          "eng.filterBlocked": "Blocked filter",
          "eng.fail.magL": "Left magneto",
          "eng.fail.magR": "Right magneto",
          "eng.fail.oil": "Oil system",
          "eng.govFail": "Governor",
          "eng.fail.gov": "Governor",
          "eng.fail.governor": "Governor",
          "eng.fail.carbIce": "Carburetor ice",
        },
        "Failures",
      );
    }
    if (["controls", "autopilot", "overview"].includes(system)) {
      for (const [key, name] of Object.entries({ pitch: "Pitch", roll: "Roll", yaw: "Yaw" }))
        edit("ctrl." + key, name, { min: -1, max: 1 }, "Flight controls");
      action(
        "center",
        "Center controls",
        () => update((d) => Object.assign(d.ctrl, { pitch: 0, roll: 0, yaw: 0 })),
        "Flight controls",
      );
      edit("pc.cutoff", "PC cutoff");
    }
    if (["flaps", "controls"].includes(system)) {
      edit("flaps.cmd", "Flap selector", flapStops[id]);
      edit("flaps.valve", "Flap valve", ["UP", "DOWN"]);
      if (id === "m20c") action("pump", "Pump flaps", () => sim.dispatch({ type: "pumpFlaps" }));
      edit("flaps.jammed", "Jammed", undefined, "Failures");
    }
    if (system === "gear") {
      edit("gear.park", "Parking brake");
      edit("gear.diff", "Differential braking", { min: -1, max: 1 });
      edit("gear.lever", "Gear lever", ["DOWN", "UP"]);
      edit("gear.latch", "Latch");
    }
    if (["cabin", "doors"].includes(system)) {
      if (id === "sr22t") {
        for (const cabin of ["L", "R"])
          control(
            "door" + cabin,
            cabin === "L" ? "Left door" : "Right door",
            s.doors[cabin],
            (position) => sim.dispatch({ type: "door", command: { cabin, position } }),
            ["latched", "unlatched", "open"],
          );
        control("bag", "Baggage door", s.doors.bag, (baggage) => sim.dispatch({ type: "door", command: { baggage } }), [
          "closed",
          "open",
        ]);
      } else {
        switches({
          "lights.door": "Left door",
          "lights.doorR": "Right door",
          "lights.bag": "Baggage door",
          "cabin.doorL": "Left door",
          "cabin.doorR": "Right door",
          "cabin.windowL": "Left window",
          "cabin.windowR": "Right window",
          "cabin.bag": "Baggage door",
          "doors.cabin": "Cabin door closed",
          "doors.baggage": "Baggage door closed",
          "doors.rear": "Rear door closed",
        });
        edit("doors.canopy", "Canopy", ["CLOSED", "GAP", "OPEN"]);
      }
    }
    if (["fuel", "engine"].includes(system)) {
      edit(
        "fuel.sel",
        "Fuel selector",
        cessna ? ["LEFT", "BOTH", "RIGHT", ...(id === "c182t" ? ["OFF"] : [])] : ["L", "R", "OFF"],
      );
      edit("fuel.pump", "Fuel pump", id === "sr22t" ? ["OFF", "BOOST", "HIGH"] : undefined);
      switches({ "fuel.boost": "Boost pump", "sw.fuelPump": "Fuel pump", "fuel.shutoff": "Fuel valve open" });
    }
    if (["electrical", "avionics", "overview"].includes(system)) {
      switches(
        {
          "elec.bat1": "BAT 1",
          "elec.bat2": "BAT 2",
          "elec.alt1": "ALT 1",
          "elec.alt2": "ALT 2",
          "elec.bat": "Battery",
          "elec.alt": "Alternator",
          "elec.master": "Master",
          "elec.avionics": "Avionics",
          "elec.avMaster": "Avionic master",
          "elec.avn1": "Avionics 1",
          "elec.avn2": "Avionics 2",
          "elec.radios": "Radios",
          "elec.essBus": "Essential bus",
          "elec.emerg": "Emergency",
          "elec.ext": "External power",
        },
        "Power",
      );
      edit("elec.stby", "Standby battery", ["OFF", "ARM"], "Power");
      switches(
        {
          "avx.backup": "Display backup",
          "avx.pfdFail": "PFD failure",
          "avx.mfdFail": "MFD failure",
          "avx.ahrsFail": "AHRS failure",
          "avx.adcFail": "ADC failure",
        },
        "Avionics",
      );
      switches(
        {
          "elec.fail.alt1": "ALT 1",
          "elec.fail.alt2": "ALT 2",
          "elec.fail.bat1": "BAT 1",
          "elec.fail.alt": "Alternator",
          "elec.fail.gen": "Generator",
          "elec.fail.bat": "Battery",
          "elec.fail.ov": "Overvoltage",
        },
        "Failures",
      );
      if (system === "electrical")
        for (const [key, label] of breakers(id, s)) {
          const cb = (d) => d.elec.cb ?? d.cb;
          control(
            "cb:" + key,
            label,
            !!cb(s)[key],
            (out) =>
              update((d) => {
                if (out) cb(d)[key] = true;
                else delete cb(d)[key];
              }),
            undefined,
            "Pulled breakers",
          );
        }
    }
    if (system === "lighting")
      switches({
        "lights.nav": "Navigation",
        "sw.nav": "Navigation",
        "lights.position": "Position",
        "lights.beacon": "Beacon",
        "sw.beacon": "Beacon",
        "lights.land": "Landing",
        "lights.landing": "Landing",
        "sw.landing": "Landing",
        "lights.strobe": "Strobe",
        "lights.taxi": "Taxi",
        "lights.ice": "Ice inspection",
        "lights.dome": "Dome",
        "lights.flood": "Flood",
        "lights.instr": "Instruments",
      });
    if (system === "pitot")
      switches({
        "pitot.heat": "Pitot heat",
        "sw.pitotHeat": "Pitot heat",
        "pitot.altStatic": "Alternate static",
        "pitot.alt": "Alternate static",
        "pitot.heaterFail": "Heater failure",
        "pitot.pitotBlocked": "Pitot blocked",
        "pitot.staticBlocked": "Static blocked",
      });
    if (system === "vacuum")
      switches({
        "vac.fail": "Pump failure",
        "eng.fail.vacPump": "Pump failure",
        "vac.filterBlocked": "Blocked filter",
      });
    if (system === "environment")
      switches({
        "env.heat": "Heat",
        "env.air": "Air",
        "env.temp": "Temperature",
        "env.ac": "Air conditioning",
        "env.recirc": "Recirculate",
        "env.vents": "Vents",
        "env.defrost": "Defrost",
        "env.dist": "Distribution",
        "env.window": "Window",
      });
    if (system === "oxygen") {
      switches({ "oxy.on": "Oxygen", "oxy.flowFault": "Flow fault" });
      OXY_SCENARIOS.forEach(([label], index) =>
        action("oxygen" + index, label, () => sim.dispatch({ type: "oxygenScenario", index }), "Start from"),
      );
    }
    if (system === "ice" && s.equip.fiki) {
      switches({ "ice.on": "Ice protection", "ice.bkup": "Backup" });
      edit("ice.mode", "Mode", ["NORM", "HIGH"]);
      edit("ice.sel", "Tank", ["AUTO", "L", "R"]);
    }
    read("Engine", s.eng.running ? "Running" : "Stopped");
    read("RPM", live.rpm);
    read("Flaps", live.flapAng, "°", 1);
    if (id === "sr20") sr20Readings(system, s, live, read);
    if (system === "fuel" || system === "overview" || system === "engine") {
      read("Left fuel", s.fuel.qL, " gal", 1);
      read("Right fuel", s.fuel.qR, " gal", 1);
    }
    if (["electrical", "avionics", "overview"].includes(system)) {
      for (const [k, label] of [
        ["mBus", "Main bus"],
        ["eBus", "Essential bus"],
        ["bus", "Bus"],
        ["mdb1", "Main distribution 1"],
        ["mdb2", "Main distribution 2"],
        ["edb", "Essential distribution"],
        ["volts", "Voltage"],
      ])
        read(label, E[k], " V", 1);
      read("Alternator", E.altAmps, " A", 1);
      read("Load", E.load, " A", 1);
      read("PFD", E.pfd);
      read("MFD", E.mfd);
    }
    if (system === "pitot") read("Pitot heater", E.pitotHeating ?? E.pitotPwr ?? E.pitotHeat);
    if (system === "flaps") read("Flap power", E.flapsPwr);
    if (system === "oxygen") read("Pressure", s.oxy.psi, " psi");
    if (system === "ice" && s.equip.fiki) {
      read("Left tank", s.ice.qL, " gal", 1);
      read("Right tank", s.ice.qR, " gal", 1);
    }
    if (system === "vacuum") read("Vacuum", live.vac, " inHg", 1);
    spin = (spin - (live.rpm * dt * 0.12 * Math.PI) / 30) % (2 * Math.PI);
    motion.spin = spin;
    motion.rpm = live.rpm;
    motion.flaps = live.flapAng / 45;
    if (id === "m20c") motion.gear = 1 - live.gearFrac;
    for (const axis of ["pitch", "roll", "yaw"]) {
      const v = (live.ctl ?? live.eff ?? s.ctrl)[axis];
      motion[axis + (v < 0 ? -1 : 1)] = Math.abs(v);
    }
    if (id === "da40") {
      // Fractions of full travel, from the air/ground stops in da40/Airplane.tsx.
      motion["door:canopy"] = s.doors.canopy === "CLOSED" ? 0 : (s.doors.canopy === "GAP" ? 1.6 : s.air ? 7 : 52) / 52;
      motion["door:rear"] = s.doors.rear ? 0 : s.air ? 12 / 82 : 1;
    }
    const doors =
      live.doors ??
      (cessna
        ? { L: s.cabin.doorL, R: s.cabin.doorR, ...s.cabin }
        : id === "sr20"
          ? { L: s.lights.door, R: s.lights.doorR, bag: s.lights.bag }
          : id === "m20c"
            ? { cabin: !s.doors.cabin, baggage: !s.doors.baggage }
            : {});
    for (const [k, v] of Object.entries(doors)) if (Number.isFinite(+v)) motion["door:" + k] = +v;
  };
}

function component(id) {
  if (id === "piston-cylinder") {
    const s = cylinder.initialBench(),
      c = cylinder.defaultBenchControls();
    return (dt, _, ui) => {
      cylinder.stepBench(s, c, dt);
      ui.field(s, "angle", "Turn crank (°)", { max: 720 });
      ui.field(c, "rpm", "RPM", { max: 2700 });
      ui.field(c, "load", "Load");
      ui.field(c, "combustionFault", "Combustion", Object.keys(cylinder.COMBUSTION_NAMES));
      ui.motion.cycle = s.angle / 720;
      ui.read("Stroke", cylinder.cylinderAt(s.angle).stroke);
      ui.read("CHT", s.cht, " °F");
      ui.read("EGT", s.egt, " °F");
    };
  }
  if (id === "governor") {
    let turns = 0;
    const s = gov.initialState(GOVERNOR),
      c = gov.defaultControls(),
      f = gov.noFailures();
    return (dt, _, ui) => {
      gov.step(GOVERNOR, s, c, "high", f, dt);
      turns += (Math.min(12, s.rpm) * dt) / 60;
      ui.motion.crank = turns % 1;
      ui.motion.governor = (turns * GOVERNOR.engine.driveRatio) % 1;
      ui.motion.lever = 1 - c.lever;
      ui.field(c, "lever", "Propeller");
      ui.field(c, "throttle", "Throttle");
      ui.field(f, "oilLoss", "Oil loss");
      ui.field(f, "stickyValve", "Sticky valve");
      ui.read("RPM", s.rpm);
      ui.read("Blade angle", s.beta, "°", 1);
      ui.read("Set RPM", gov.setRpm(GOVERNOR, c.lever));
    };
  }
  if (id === "pitot-static") {
    const inputs = pitot.defaultInputs(),
      s = pitot.initialState(PITOT_STATIC, inputs);
    return (dt, _, ui) => {
      pitot.step(PITOT_STATIC, s, inputs, dt);
      const glass = inputs.avionics === "g1000";
      ui.control(
        "avionics",
        "Panel",
        glass ? "G1000" : "Six-pack",
        (v) => {
          inputs.avionics = v === "G1000" ? "g1000" : "six-pack";
        },
        ["Six-pack", "G1000"],
      );
      const [min, max] = PITOT_STATIC.handbook.kollsman;
      const setting = (key, label) =>
        ui.control(
          key,
          label,
          inputs.cockpit[key],
          (v) => {
            inputs.cockpit[key] = Math.round(v * 100) / 100;
          },
          { min, max },
        );
      if (glass) {
        ui.flight = pitotDisplay(s, inputs);
        ui.field(inputs.failures, "adc", "ADC failure");
        setting("baro", "PFD BARO (inHg)");
      }
      setting("kollsman", glass ? "Standby altimeter (inHg)" : "Altimeter (inHg)");
      ui.field(inputs.controls, "kcas", "Airspeed (kt)", { max: 180 });
      ui.field(inputs.controls, "alt", "Altitude (ft)", { max: 14000 });
      ui.field(inputs.cockpit, "pitotHeat", "Pitot heat");
      ui.field(inputs.cockpit, "altStatic", "Alternate static");
      ui.field(inputs.failures, "ram", "Ram inlet blocked");
      ui.field(inputs.failures, "drain", "Drain blocked");
      ui.field(inputs.failures, "portL", "Static port blocked");
      ui.read(glass ? "Standby airspeed" : "Airspeed", s.ias, " kt");
      ui.read(glass ? "Standby altitude" : "Altitude", s.alt, " ft");
      if (!glass) ui.read("Vertical speed", s.vsi, " ft/min");
    };
  }
  if (id === "surefly") {
    let turns = 0;
    const x = { mode: "advance", volts: 13.8, ignition: true, rpm: 2400, map: 22, ambient: 29.92, hose: true };
    return (dt, _, ui) => {
      turns = (turns + (Math.min(12, x.rpm) * dt) / 60) % 1;
      ui.motion.turns = turns;
      ui.field(x, "mode", "Timing mode", ["fixed", "advance"]);
      ui.field(x, "rpm", "RPM", { max: 2700 });
      ui.field(x, "map", "Manifold pressure (inHg)", { max: 30 });
      ui.field(x, "ignition", "Ignition");
      ui.field(x, "hose", "Pressure hose");
      const f = firing({ ...x, dip: dipFor(25, x.mode) });
      ui.read("Timing", f.btdc, "° BTDC", 1);
      ui.note = f.why;
    };
  }
  throw Error("Unknown model " + id);
}
function flight(id) {
  const replay = id === "c5-diego-garcia";
  let t = replay ? T_START : 0,
    pattern = makePattern(15),
    wind = 15;
  return (dt, _, ui) => {
    const end = replay ? T_END : pattern.duration;
    t = Math.min(end, t + dt);
    ui.control("time", "Time (s)", t, (v) => (t = v), { min: replay ? T_START : 0, max: end });
    ui.action("restart", "Restart", () => (t = replay ? T_START : 0));
    if (replay) {
      const f = sample(t);
      Object.assign(ui.motion, {
        bank: f.bank,
        pitch: f.pitch,
        gear: f.gearTravel,
        slat: f.slats,
        flap: f.flaps / 100,
      });
      ui.read("Airspeed", f.iasFloor ? "≤ 50 kt" : Math.round(f.ias) + " kt");
      ui.read("Altitude", f.alt, " ft");
      ui.read("Bank", f.bank, "°", 1);
      ui.read("Pitch", f.pitch, "°", 1);
      ui.read("Gear handle", f.gear);
      ui.read("Flaps", f.flaps, "%");
      for (const m of MOMENTS) {
        if (m.t <= t) ui.note = m.title + "\n" + m.text;
        ui.action(String(m.t), m.title, () => (t = m.t), "Moments");
      }
    } else {
      ui.control(
        "wind",
        "Wind (kt)",
        wind,
        (value) => {
          wind = value;
          pattern = makePattern(value);
          t = 0;
        },
        [0, 15],
      );
      const f = pattern.sample(t);
      Object.assign(ui.motion, { x: f.x, z: f.z, height: f.altitudeFt / 1000, yaw: f.yaw, roll: f.roll, wind });
      ui.read("Phase", PHASES[f.phase]);
      ui.read("Pivotal altitude", f.altitudeFt, " ft");
      ui.read("Groundspeed", f.groundspeedKt, " kt", 1);
      PHASES.forEach((name, i) => ui.action("phase" + i, name, () => (t = pattern.starts[i]), "Phases"));
    }
  };
}
function start(id) {
  cockpits.delete(id);
  drawn.delete(id);
  if (fleet[id]) return aircraft(id);
  if (id === "falcon6x") {
    const study = { pose: "neutral", entry: 0 };
    cockpits.set(id, () => ({}));
    return (dt, _, ui) => {
      ui.field(study, "pose", "Flaperons", ["neutral", "lift", "left", "right"]);
      ui.field(study, "entry", "Airstair extension");
      ui.motion.entry = study.entry;
      ui.motion[study.pose] = 1;
    };
  }
  if (id === "c5-diego-garcia" || id === "eights-on-pylons") return flight(id);
  return component(id);
}

const sessions = new Map();
let bindings = new Map(),
  active;
// Swift controls send numeric slider values, toggle states or choice indices. Handlers
// are restricted to those in the current model and system, with no dynamic code evaluation.
// One context per study window. Only the native clock opts into deltas. Commands,
// resets and system changes always carry a complete panel for the new selection.
let previousPanel;
export function frame(id, system, elapsed, key, value, incremental = false) {
  if (key === "$reset") sessions.delete(id);
  else if (key && active === id) bindings.get(key)?.(value);
  if (!sessions.has(id)) sessions.set(id, start(id));
  active = id;
  bindings = new Map();
  const controls = [],
    readings = [],
    motion = {};
  function control(key, label, v, set, options, section = "Controls") {
    const choices = Array.isArray(options) ? options : null;
    const kind = choices ? "choice" : typeof v === "boolean" ? "switch" : "slider";
    const min = options?.min ?? 0,
      max = options?.max ?? 1;
    controls.push({
      id: key,
      label,
      kind,
      section,
      min,
      max,
      value: choices ? choices.indexOf(v) : +v,
      options: choices?.map(String),
    });
    bindings.set(key, (x) => set(choices ? choices[x] : kind === "switch" ? !!x : Math.min(max, Math.max(min, x))));
  }
  function action(id, label, set, section = "Controls") {
    controls.push({ id, label, section, kind: "button" });
    bindings.set(id, set);
  }
  function read(label, value, unit = "", digits = 0) {
    if (value == null) return;
    readings.push([
      label,
      typeof value === "number"
        ? value.toFixed(digits) + unit
        : typeof value === "boolean"
          ? value
            ? "On"
            : "Off"
          : String(value),
    ]);
  }
  const ui = {
    alerts: [],
    motion,
    read,
    control,
    action,
    field: (o, k, label, options, section) => control(k, label, o[k], (v) => (o[k] = v), options, section),
  };
  sessions.get(id)(elapsed, system, ui);
  const panel = { controls, readings, alerts: ui.alerts, note: ui.note, buses: ui.buses, flight: ui.flight };
  if (!incremental) {
    previousPanel = undefined;
    return JSON.stringify({ ...panel, motion });
  }
  const json = JSON.stringify(panel);
  const unchanged = elapsed > 0 && !key && previousPanel === json;
  previousPanel = json;
  // Keep actions bound to the latest simulation even when all labels and values
  // are unchanged. Avoid decoding the entire breaker panel for a propeller tick.
  return unchanged ? JSON.stringify({ motion }) : JSON.stringify({ ...panel, motion });
}

/** PFD and MFD inputs for the 3D cockpit in any system. The avionics studies carry their own. */
export function glass(id) {
  return JSON.stringify(cockpits.get(id)?.().glass ?? null);
}
/** Changed instrument faces, each as [face, word count, ...display-list words]. */
export function faces(id, all) {
  const cockpit = cockpits.get(id)?.();
  if (!cockpit) return new Uint32Array();
  const last = (all ? undefined : drawn.get(id)) ?? [];
  const next = drawFaces(id, cockpit.live, cockpit).map(([, words]) => words);
  drawn.set(id, next);
  return new Uint32Array(
    next.flatMap((words, i) =>
      last[i]?.length === words.length && words.every((word, n) => word === last[i][n])
        ? []
        : [i, words.length, ...words],
    ),
  );
}
