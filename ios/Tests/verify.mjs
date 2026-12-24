// Run against the final bundle, in a realm with the same lack of browser globals as JSContext.
import { nodeSimulation } from "../../simulation/node.mjs";
import { displayList } from "../../simulation/wasm.ts";
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { runInNewContext } from "node:vm";
import { resolve } from "node:path";

const file = (name) => resolve(import.meta.dirname, "../Library", name);
const read = (name) => readFileSync(file(name), "utf8");
const library = JSON.parse(read("library.json"));
// Optional differential test. Keep exact floating-point records, including
// NaNs and infinities, for independent playback through the native C ABI.
const {
  values: { trace: traceFile, "gdu-trace": gduTraceFile },
} = parseArgs({
  options: { trace: { type: "string" }, "gdu-trace": { type: "string" } },
});
const encode = (data) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("base64");
const trace = [];
const gduTrace = new Map();
const counts = new Map();
let displayPages = 0;
const host = nodeSimulation();
if (traceFile) {
  const run = host.__airplaneSim;
  host.__airplaneSim = (op, data) => {
    const n = (counts.get(op) ?? 0) + 1;
    counts.set(op, n);
    // Keep each engine preset and sample long sequences at powers of two.
    if (n > 16 && op !== 1 && (n & (n - 1)) !== 0) return run(op, data);
    const before = encode(data);
    const result = run(op, data);
    trace.push({ op, before, after: encode(data) });
    return result;
  };
}
const native = JSON.parse(read("engines.json"));
const script = read("solver.js");
assert.ok(!script.includes("WebAssembly") && !script.includes("AGFzbQ"));
// Shared instrument drawing runs against ios/Export/canvas.js. Nothing may reach for a real canvas.
assert.doesNotMatch(script, /createElement\(|OffscreenCanvas|\.drawImage\(/, "Keep browser canvases out of JSContext");
const program = runInNewContext(script + ";Study", host);
assert.equal(Object.keys(native.models).length, 7);
// Walk each recorded face with the same operation sizes as the player in G1000.swift.
function checkFace(words, name) {
  const pathWords = [2, 2, 5, 5, 4, 0];
  const sizes = { 1: 0, 2: 0, 4: 2, 5: 1, 6: 2, 8: 7, 18: 2 };
  let i = 0,
    depth = 0;
  const path = () => {
    for (let n = words[i++]; n > 0; n--) {
      const verb = words[i++];
      assert.ok(verb < 6, name + " path");
      i += pathWords[verb];
    }
  };
  while (i < words.length) {
    const op = words[i++];
    if (op in sizes) i += sizes[op];
    else if (op === 12) i += 6 + Math.ceil(words[i + 6] / 4) + 1;
    else if (op === 13) i += 9 + 2 * words[i + 8];
    else if (op === 16) {
      i += 4;
      path();
    } else if (op === 17) path();
    else assert.fail(name + ": unknown operation " + op);
    depth += (op === 1) - (op === 2);
    assert.ok(depth >= 0, name + " state");
  }
  assert.equal(i, words.length, name + " length");
  assert.equal(depth, 0, name + " state");
}
function frame(id, sys, key = "", value = 0, dt = 0) {
  const state = JSON.parse(program.frame(id, sys, dt, key, value));
  const json = state.flight?.gdu;
  if (!json) return state;
  // Validate the data for both layouts even when a screen is powered off.
  // Save one sample per command/page, keeping the most recent tick in each view.
  for (const screen of state.flight.singleDisplay ? ["pfd"] : ["pfd", "mfd"]) {
    const mfd = screen === "mfd";
    const words = displayList(json, mfd);
    displayPages++;
    if (gduTraceFile) {
      const name = [id, sys, key || "tick", value, screen].join("/");
      gduTrace.set(name, { name, json, mfd, words: encode(words) });
    }
  }
  return state;
}
const gdu = ({ flight }) => JSON.parse(flight.gdu);
const input = (state, key) => state.controls.find((c) => c.id === key)?.value;
const models = new Set(library.map((m) => m.id));
assert.equal(models.size, library.length);
const tracks = {};
let views = 0,
  changes = 0;
for (const model of library) {
  const { id } = model;
  const { parts, walk, groundY } = JSON.parse(read(id + ".json"));
  assert.equal(Number.isFinite(groundY), model.category === "Airplanes", id + " aircraft ground height");
  const vertices = statSync(file(id + ".vertices")).size / 24;
  assert.ok(Number.isInteger(vertices) && vertices > 0);
  // Every instrument on the panel has a place in the shared picture and a drawing.
  const { faces } = JSON.parse(read(id + ".json"));
  const screens = parts.flatMap((p) => (p.screen && !["pfd", "mfd"].includes(p.screen) ? [p.screen] : []));
  const list = program.faceList(id);
  assert.equal(JSON.stringify(faces?.items.map((f) => [f.key, ...f.px]) ?? []), JSON.stringify(list), id + " faces");
  assert.deepEqual(faces?.items.map((f) => f.key) ?? [], screens, id + " panel");
  if (faces) {
    assert.ok(faces.width <= 4096 && faces.height <= 4096);
    for (const f of faces.items) assert.ok(f.x + f.w <= faces.width && f.y + f.h <= faces.height);
    program.frame(id, model.systems[0].id, 0.05, "", 0);
    const words = Array.from(program.faces(id, true));
    let n = 0;
    for (let i = 0; i < words.length; n++) {
      assert.equal(words[i], n);
      checkFace(words.slice(i + 2, i + 2 + words[i + 1]), id + " " + screens[n]);
      i += 2 + words[i + 1];
    }
    assert.equal(n, screens.length);
    // A paused airplane sends nothing new.
    assert.equal(program.faces(id, false).length, 0, id + " idle faces");
    const glass = JSON.parse(program.glass(id));
    assert.equal(
      !!glass?.gdu,
      parts.some((p) => p.screen === "pfd"),
      id + " cockpit displays",
    );
  }
  const buffer = readFileSync(file(id + ".indices"));
  const indices = new Uint32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
  assert.ok(indices.length > 0 && indices.length % 3 === 0 && indices.every((i) => i < vertices), id);
  const data = readFileSync(file(id + ".vertices"));
  for (let i = 16; i < data.length; i += 24)
    if (data.readUInt32LE(i) >= parts.length) throw Error(id + ": invalid part");
  assert.ok(parts.length < 65535);
  if (model.category === "Airplanes")
    assert.ok(
      parts.some((p) => p.painted),
      id,
    );
  if (id === "sr22t") {
    assert.ok(parts.some((p) => p.name === "Left cabin door" && p.painted));
    assert.ok(parts.some((p) => p.name === "Door window" && p.solid === p.color));
  }
  if (["sr20", "sr22t", "c172s", "c182t"].includes(id))
    for (const p of parts.filter((p) => /^(Left|Right) cabin door$/.test(p.name) && p.painted))
      assert.ok(p.interior, id + ": " + p.name + " has no plain inside");
  if (id === "falcon6x") assert.ok(parts.some((p) => p.id.endsWith("/flight-deck.hud") && p.glass));
  if (id === "sr20") {
    // Interior trim keeps its own color with X-ray off, instead of the exterior white.
    for (const name of ["Crew footwell trim", "Flap switch panel"])
      assert.ok(
        parts.some((p) => p.name === name && p.skin && p.solid === p.color),
        name,
      );
  }
  if (["sr20", "c172s", "c182t", "da40", "m20c"].includes(id)) {
    const cowling = parts.filter((p) => p.name === "Cowling inspection region");
    assert.ok(cowling.length && cowling.every((p) => p.spotlightOnly), id + " inspection overlay");
    assert.ok(
      parts.some((p) => !p.spotlightOnly && p.sys.includes("engine")),
      id + " engine",
    );
  }
  if (parts.some((p) => p.painted)) {
    const png = readFileSync(file(id + ".png"));
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    assert.ok(png.readUInt32BE(16) <= 3072 && png.readUInt32BE(20) <= 2048);
  }
  if (id === "c5-diego-garcia") assert.equal(statSync(file(id + ".morph")).size, vertices * 12);
  tracks[id] = new Set(parts.flatMap((p) => Object.keys(p.motion)));
  for (const step of walk) assert.ok(step.cam.flat().every(Number.isFinite));
  for (const system of model.systems) {
    if (native.models[id]) {
      const { presets, controls } = native.models[id];
      assert.ok(presets.idle && Object.keys(presets).length > 1);
      assert.equal(new Set(controls.map((c) => c.id)).size, controls.length);
      for (const [name, encoded] of Object.entries(presets)) {
        const bytes = Uint8Array.from(Buffer.from(encoded, "base64"));
        const data = new Float64Array(bytes.buffer);
        data[native.input.dt] = 0.05;
        host.__airplaneSim(1, data);
        for (const offset of Object.values(native.output)) assert.ok(Number.isFinite(data[offset]), id + "/" + name);
      }
      for (const control of controls)
        if (!["cycle", "explode"].includes(control.id) && control.kind !== "button")
          assert.ok(native.input[control.id] !== undefined, id + "/" + control.id);
      views++;
      continue;
    }
    const f = frame(id, system.id, "", 0, 0.05);
    views++;
    assert.equal(new Set(f.controls.map((c) => c.id)).size, f.controls.length, id + "/" + system.id);
    assert.ok(Object.values(f.motion).every(Number.isFinite), id);
    for (const c of f.controls) {
      const inputs =
        c.kind === "choice"
          ? c.options.map((_, i) => i)
          : c.kind === "slider"
            ? [c.min, c.max]
            : c.kind === "switch"
              ? [+!c.value]
              : [0];
      for (const value of inputs) {
        const after = frame(id, system.id, c.id, value, 0.05);
        changes++;
        const context = [id, system.id, c.id, value].join("/");
        assert.ok(Object.values(after.motion).every(Number.isFinite), context);
        assert.ok(
          after.readings.every(([, text]) => !text.includes("NaN")),
          context,
        );
        assert.ok(
          after.controls.every(
            (item) =>
              item.kind === "button" ||
              (Number.isFinite(item.value) && (item.kind !== "choice" || item.options[item.value] !== undefined)),
          ),
          context,
        );
      }
      frame(id, system.id, "$reset");
      if (c.kind === "button") continue;
      assert.ok(Number.isFinite(c.value), id + " " + c.id);
      if (c.kind === "choice") assert.ok(c.options[c.value] !== undefined, id + " " + c.id);
      if (c.kind === "slider") assert.ok(c.min <= c.value && c.value <= c.max, id + " " + c.id);
    }
  }
}

for (const model of library.filter((m) => m.category === "Airplanes" && m.id !== "falcon6x")) {
  for (const key of ["pitch1", "roll-1", "yaw1", "flaps"]) assert.ok(tracks[model.id].has(key), model.id + " " + key);
}
for (const { id } of library.filter((m) => m.category === "Engines")) {
  assert.ok(tracks[id].has("cycle"));
  assert.ok(native.models[id]);
}
assert.ok(tracks.io390.has("explode"));
assert.ok(tracks.da40.has("door:canopy"));
assert.ok(tracks["fuel-injector"].has("throttle"));
assert.ok(tracks.carburetor.has("mixture"));
assert.ok(tracks.surefly.has("turns"));
assert.ok(tracks.governor.has("lever"));

const cessna = (key, value) => frame("c172s", "electrical", key, value);
cessna();
assert.equal(input(cessna("coldDark"), "elec.bat"), 0);
assert.equal(input(cessna("elec.alt", 1), "elec.bat"), 1);
assert.equal(input(cessna("elec.bat", 0), "elec.alt"), 0);
assert.equal(input(cessna("cruise"), "elec.alt"), 1);
assert.equal(input(cessna(), "cb:E1:FUEL PUMP"), undefined);
assert.equal(input(cessna("cb:ESS:PFD", 1), "cb:ESS:PFD"), 1);
frame("c172s", "flaps");
assert.ok(frame("c172s", "flaps", "flaps.cmd", 2, 0.5).motion.flaps > 0);
frame("sr20", "electrical");
assert.ok(frame("sr20", "electrical", "elec.fail.alt1", 1).alerts.some((a) => a[1].includes("ALT 1")));
assert.equal(input(cessna(), "cb:ESS:PFD"), 1);
assert.equal(input(cessna("$reset"), "cb:ESS:PFD"), 0);
frame("falcon6x", "controls");
assert.equal(frame("falcon6x", "controls", "pose", 1).motion.lift, 1);
frame("eights-on-pylons", "overview");
assert.equal(frame("eights-on-pylons", "overview", "wind", 0).motion.wind, 0);
// The optional equipment must affect geometry, the board and the study text together.
const sr22 = JSON.parse(read("sr22t.json"));
assert.ok(sr22.parts.some((p) => p.equipment === false) && sr22.parts.some((p) => p.equipment === true));
assert.ok(sr22.walk.some((step) => step.standard.includes("FIKI")));
assert.ok(sr22.standardWalk.every((step) => !step.standard.includes("FIKI")));
assert.ok(sr22.walk.some((step) => step.motion.flaps > 0));
frame("sr22t", "overview", "$reset");
assert.equal(frame("sr22t", "overview", "equip.fiki", 0).motion.equipment, 0);
assert.equal(input(frame("sr22t", "electrical"), "cb:ICE PROTECT 1"), undefined);
assert.equal(input(frame("sr22t", "electrical"), "cb:ICE LIGHTS"), 0);
assert.ok(tracks.falcon6x.has("entry"));
frame("falcon6x", "cabin");
assert.equal(frame("falcon6x", "cabin", "entry", 0.5).motion.entry, 0.5);
for (const id of ["c172s", "c182t", "da40"]) {
  const set = (key = "", value = 0, dt = 0.05) => frame(id, "autopilot", key, value, dt);
  const sources = set("$reset").controls.find((control) => control.id === "fs:navSrc").options;
  assert.deepEqual(sources, id === "da40" ? ["GPS", "LOC1", "VOR2"] : ["GPS", "VOR1", "LOC1", "VOR2"], id);
  set("cruise");
  for (let i = 0; i < 150; i++) set("", 0, 0.1);
  const readout = (key) => Object.fromEntries(set(key).readings);
  assert.equal(readout("ap:AP").Autopilot, "On", id);
  assert.match(readout("ap:HDG").Active, /HDG/, id);
  // The GFC 700 status goes on the PFD. The C182T's KAP 140 has its own display.
  const guided = gdu(set("fs:hdgBug", 211, 0));
  assert.equal(guided.f.hdgBug, 211, id);
  if (id === "c182t") assert.equal(guided.afcs, null);
  else {
    assert.equal(guided.afcs.ap, true, id);
    assert.equal(guided.afcs.lat, "HDG", id);
  }
  set(id === "c182t" ? "apFail:p" : "apFail:pitch", 1);
  assert.equal(readout().Autopilot, "Off", id);
  assert.ok(set().flight.powered);
  const bus = frame(id, "electrical");
  assert.ok(bus.buses.every((b) => Number.isFinite(b.volts) && b.source.length));
  assert.ok(frame(id, "electrical", "avx.ahrsFail", 1));
  assert.equal(set().flight.bank, null);
}

for (const id of ["sr20", "sr22t", "c172s", "c182t", "da40"]) {
  const { parts } = JSON.parse(read(id + ".json"));
  assert.deepEqual(
    parts
      .filter((p) => ["pfd", "mfd"].includes(p.screen))
      .map((p) => p.screen)
      .sort(),
    ["mfd", "pfd"],
    id,
  );
  const { flight } = frame(id, "avionics", "$reset");
  assert.ok(flight.pfd && flight.mfd && flight.distribution.length, id);
  assert.ok(Number.isFinite(flight.altitude), id);
  const data = gdu({ flight });
  assert.equal(data.style ?? "g1000", id.startsWith("sr") ? "perspective" : "g1000", id);
  assert.equal(data.f.alt, flight.altitude, id);
  assert.ok(
    data.eis.some((g) => g.key === "rpm" && g.value > 0),
    id,
  );
  assert.equal(data.reversion, false, id);
  // DISPLAY BACKUP and automatic reversion while paused. The surviving
  // screen needs the same PFD, EIS and annunciations as the web study.
  assert.equal(gdu(frame(id, "avionics", "avx.backup", 1)).reversion, true, id);
  frame(id, "avionics", "avx.backup", 0);
  const failed = frame(id, "avionics", "avx.pfdFail", 1);
  assert.ok(!failed.flight.pfd && failed.flight.mfd && gdu(failed).reversion, id);
  frame(id, "avionics", "$reset");
}
frame("c182t", "avionics", "$reset");
assert.equal(gdu(frame("c182t", "avionics", "avx.eisPage", 1)).eisTitle, "SYSTEM");
frame("c172s", "avionics", "$reset");
assert.equal(gdu(frame("c172s", "avionics", "fs:navSrc", 2)).f.navSrc, "LOC1");
assert.equal(gdu(frame("c172s", "avionics", "avx.adcFail", 1)).f.fail.air, true);
const mfdLost = frame("c172s", "avionics", "avx.mfdFail", 1);
assert.ok(mfdLost.flight.pfd && !mfdLost.flight.mfd && gdu(mfdLost).reversion);
assert.equal(frame("c172s", "avionics", "avx.pfdFail", 1).flight.powered, false);
frame("sr22t", "avionics", "$reset");
const switched = gdu(frame("sr22t", "avionics", "avx.fail.adahrs1", 1));
assert.deepEqual(switched.reversionary, ["USING AHRS2", "USING ADC2"]);
assert.ok(switched.comparators.some((c) => c.text === "VDI NO COMP"));
assert.equal(gdu(frame("sr22t", "avionics", "avx.fail.adahrs2", 1)).f.fail.att, true);
// The SR20 displays follow its flight state, with no autopilot or shared failure flags.
const sr20 = (system, key = "", value = 0, seconds = 0) => {
  let state = frame("sr20", system, key, value, 0);
  for (let t = 0; t < seconds; t += 0.05) state = frame("sr20", system, "", 0, 0.05);
  return state;
};
const reading = (state, name) => Object.fromEntries(state.readings)[name];
const cruising = sr20("avionics", "$reset");
assert.equal(Math.round(cruising.flight.altitude), 4500);
assert.equal(gdu(cruising).f.navValid ?? true, true);
assert.ok(gdu(cruising).f.fail == null);
assert.ok(!cruising.controls.some((c) => c.id.startsWith("ap")));
sr20("engine");
sr20("engine", "eng.lever", 0.2, 40);
const slowed = sr20("avionics");
assert.ok(slowed.flight.airspeed < cruising.flight.airspeed - 10);
assert.equal(gdu(slowed).f.ias, slowed.flight.airspeed);
// Cold start in CUTOFF: priming first, then the mixture must come up (POH 4-10, 4-11).
sr20("engine", "ground");
assert.equal(sr20("avionics").flight.altitude, 0);
sr20("engine");
sr20("engine", "eng.key", 0, 1);
assert.equal(reading(sr20("engine"), "Engine"), "Stopped");
sr20("engine", "eng.cold", 1);
sr20("engine", "eng.mix", 0);
assert.equal(reading(sr20("engine", "eng.key", 4, 3), "Engine"), "Stopped");
sr20("engine", "fuel.boost", 1);
sr20("engine", "eng.mix", 1, 3.5);
assert.equal(reading(sr20("engine", "eng.mix", 0), "Prime"), "Primed");
assert.equal(reading(sr20("engine", "eng.key", 4, 2), "Engine"), "Running");
assert.equal(reading(sr20("engine", "", 0, 8), "Engine"), "Stopped");
sr20("pitot", "$reset");
assert.ok(sr20("pitot", "stall.aoa", 15, 60).alerts.some(([, text]) => text === "STALL"));
sr20("pitot", "levelOff", 0, 60);
assert.ok(!sr20("pitot").alerts.some(([, text]) => text === "STALL"));
sr20("flaps", "$reset");
sr20("flaps");
assert.ok(sr20("flaps", "flaps.cmd", 2, 14).alerts.some(([, text]) => text === "FLAPS OVERSPEED"));
frame("sr20", "electrical", "$reset");
frame("sr20", "electrical", "cb:ENGINE INSTR", 1);
const noEis = gdu(frame("sr20", "avionics"));
assert.equal(noEis.pctPower, null);
assert.ok(noEis.eis.every((g) => g.value === null));
frame("sr20", "avionics", "avx.dualAdahrs", 0);
assert.equal(frame("sr20", "avionics", "avx.ahrs1Fail", 1).flight.bank, null);
const panel = (key, value, dt) => frame("pitot-static", "overview", key, value, dt);
assert.equal(panel("$reset").flight, undefined);
const glass = panel("avionics", 1);
assert.ok(glass.flight.singleDisplay && glass.flight.pfd && !glass.flight.mfd);
assert.equal(gdu(glass).f.ias, glass.flight.airspeed);
const adjusted = panel("baro", 30.02, 0.5);
assert.equal(gdu(adjusted).f.baro, 30.02);
assert.ok(adjusted.flight.altitude > glass.flight.altitude);
const noAir = panel("adc", 1);
assert.equal(gdu(noAir).f.fail.air, true);
assert.equal(noAir.flight.airspeed, null);
assert.ok(noAir.readings.some(([name]) => name === "Standby airspeed"));
assert.equal(panel("avionics", 0).flight, undefined);
const tick = (elapsed, key = "") => JSON.parse(program.frame("falcon6x", "cabin", elapsed, key, 1, true));
assert.ok(tick(0).controls.length);
assert.equal(tick(0.05).controls, undefined);
assert.equal(tick(0.05).motion.entry, 0.5);
assert.equal(input(tick(0, "entry"), "entry"), 1);
assert.ok(tick(0).controls.length);
console.log(
  "Native geometry and simulation checks passed for",
  library.length,
  "models and",
  views,
  "views and",
  changes,
  "control changes and",
  displayPages,
  "display pages",
);

if (traceFile) writeFileSync(traceFile, JSON.stringify(trace));
if (gduTraceFile) writeFileSync(gduTraceFile, JSON.stringify([...gduTrace.values()]));
