// Run against the final bundle, in a realm with the same lack of browser globals as JSContext.
import { nodeSimulation } from "../../simulation/node.mjs";
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { resolve } from "node:path";

const file = (name) => resolve(import.meta.dirname, "../Library", name);
const read = (name) => readFileSync(file(name), "utf8");
const library = JSON.parse(read("library.json"));
// Optional differential test. Keep exact floating-point records, including
// NaNs and infinities, for independent playback through the native C ABI.
const traceFile = process.argv[2] === "--trace" ? process.argv[3] : undefined;
const trace = [];
const counts = new Map();
const host = nodeSimulation();
if (traceFile) {
  const run = host.__airplaneSim;
  const encode = (data) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("base64");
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
const program = runInNewContext(script + ";Study", host);
assert.equal(Object.keys(native.models).length, 7);
const frame = (id, sys, key = "", value = 0, dt = 0) => JSON.parse(program.frame(id, sys, dt, key, value));
const input = (state, key) => state.controls.find((c) => c.id === key)?.value;
const models = new Set(library.map((m) => m.id));
assert.equal(models.size, library.length);
const tracks = {};
let views = 0,
  changes = 0;
for (const model of library) {
  const { id } = model;
  const { parts, walk } = JSON.parse(read(id + ".json"));
  const vertices = statSync(file(id + ".vertices")).size / 24;
  assert.ok(Number.isInteger(vertices) && vertices > 0);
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
  set("$reset");
  set("cruise");
  for (let i = 0; i < 150; i++) set("", 0, 0.1);
  const readout = (key) => Object.fromEntries(set(key).readings);
  assert.equal(readout("ap:AP").Autopilot, "On", id);
  assert.match(readout("ap:HDG").Active, /HDG/, id);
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
      .filter((p) => p.screen)
      .map((p) => p.screen)
      .sort(),
    ["mfd", "pfd"],
    id,
  );
  const { flight } = frame(id, "avionics", "$reset");
  assert.ok(flight.pfd && flight.mfd && flight.distribution.length, id);
  assert.ok(Number.isFinite(flight.altitude), id);
}
frame("sr20", "avionics");
frame("sr20", "avionics", "avx.dualAdahrs", 0);
assert.equal(frame("sr20", "avionics", "avx.ahrs1Fail", 1).flight.bank, null);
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
  "control changes",
);

if (traceFile) writeFileSync(traceFile, JSON.stringify(trace));
