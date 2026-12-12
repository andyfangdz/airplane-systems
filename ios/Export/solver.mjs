import { nodeSimulation } from "../../simulation/node.mjs";
import { build } from "vite";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { readFile, writeFile } from "node:fs/promises";

export async function solver(root, output, load) {
  const engines = await engineLibrary(load);
  await writeFile(resolve(output, "engines.json"), JSON.stringify(engines));
  const result = await build({
    configFile: false,
    plugins: [
      {
        name: "cirrus-study-data",
        enforce: "pre",
        transform(code, id) {
          if (id.endsWith("/simulation/wasm.ts"))
            return `
            export function invoke(op,data) {
              if (!globalThis.__airplaneSim(op,data)) throw Error("Invalid simulation record " + op);
            }
          `;
          // Share the original cruise picture, control deflections and sensor
          // invalidation rules without importing either canvas renderer.
          if (/\/aircraft\/(sr20|sr22t)\/displays\.ts$/.test(id)) return code + "\nexport { flight as studyFlight };";
        },
      },
    ],
    root,
    resolve: { alias: { "@": root } },
    logLevel: "warn",
    build: {
      target: "safari17",
      write: false,
      lib: { entry: resolve(root, "ios/Export/runtime.js"), name: "Study", formats: ["iife"] },
    },
  });
  const { code } = result[0].output[0];
  const program = runInNewContext(code + ";Study", nodeSimulation(), { timeout: 10000 });
  await writeFile(resolve(output, "solver.js"), code);
  const notices = await Promise.all(
    ["LICENSE", "node_modules/zustand/LICENSE"].map((file) => readFile(resolve(root, file), "utf8")),
  );
  await writeFile(resolve(output, "Acknowledgments.txt"), "Airplane Systems\n" + notices.join("\nZustand\n"));
  return { program, engines };
}

// Resolve every offset from Rust's record declarations. The offline Swift
// host restores a copy of a settled state, including IEEE-754 infinities.
async function engineLibrary(load) {
  const { ENGINES } = await load("engines/index.ts");
  const { scenariosFor, labelOf } = await load("engines/model/scenarios.ts");
  const { noFailures, ratedGrossHp, ratedAirLbH } = await load("engines/model/engine.ts");
  const { engineRecord } = await load("engines/model/rust.ts");
  const { EngineInput, EngineState } = await load("simulation/layout.generated.ts");
  const input = Object.fromEntries(EngineInput.map((key, n) => [key, EngineState.length + n]));
  const output = Object.fromEntries(["rpm", "map", "hp", "fuel"].map((key) => [key, EngineState.indexOf(key)]));
  const models = {};
  for (const spec of ENGINES) {
    const scenarios = scenariosFor(spec);
    const presets = {};
    for (const scenario of scenarios) {
      const failures = noFailures(spec);
      const { s, c, env } = scenario.run(spec, failures);
      const state = engineRecord(
        spec,
        s,
        c,
        env,
        noFailures(spec),
        0,
        1,
        ratedGrossHp(spec),
        spec.fuelSystem.kind === "continental" ? 0 : ratedAirLbH(spec),
      );
      const bytes = Buffer.alloc(state.byteLength);
      state.forEach((x, n) => bytes.writeDoubleLE(x, n * 8));
      presets[scenario.id] = bytes.toString("base64");
    }
    const accessory = spec.id === "io390" ? "fuel-injector" : spec.id === "o360" ? "carburetor" : null;
    for (const id of accessory ? [spec.id, accessory] : [spec.id]) {
      const controls = [];
      function control(id, label, kind = "slider", section = "Controls", max = 1, options) {
        controls.push({ id, label, kind, section, min: 0, max, options });
      }
      if (id !== accessory) {
        if (spec.illustratedInstallation) control("explode", "Explode assemblies", "switch");
        control("cycle", "Turn crank (°)", "slider", "Controls", 720);
      }
      control("throttle", "Throttle");
      control("mixture", "Mixture");
      if (!["fixed", "fixed-pitch"].includes(spec.propeller.control)) control("prop", "Propeller");
      // Magnetos use the bit mask from engines/model/rust.ts, reordered for the cockpit switch in Swift.
      control("mags", "Magnetos", "choice", "Controls", 4, ["OFF", "R", "L", "BOTH", "START"]);
      if (spec.fuelSystem.kind === "carburetor") control("carbHeat", "Carburetor heat");
      else control("boost", "Boost pump", "switch");
      control("magL", "Left magneto", "switch", "Failures");
      control("magR", "Right magneto", "switch", "Failures");
      for (const scenario of scenarios) control(scenario.id, labelOf(scenario, spec), "button", "Start from");
      models[id] = { controls, presets, accessory: id === accessory };
    }
  }
  return { input, output, models };
}
