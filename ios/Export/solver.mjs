import { build } from "vite";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { readFile, writeFile } from "node:fs/promises";

export async function solver(root, output, load) {
  // Settling a warm engine can take thousands of simulation steps. Do it once here,
  // keeping non-finite timers intact and decoding a fresh mutable state on each reset.
  const { ENGINES } = await load("engines/index.ts");
  const { scenariosFor, labelOf } = await load("engines/model/scenarios.ts");
  const { noFailures } = await load("engines/model/engine.ts");
  const { encodeCheckpoint } = await load("lib/checkpoint.ts");
  const presets = {};
  for (const spec of ENGINES) {
    presets[spec.id] = scenariosFor(spec).map((scenario) => ({
      id: scenario.id,
      label: labelOf(scenario, spec),
      state: encodeCheckpoint(scenario.run(spec, noFailures(spec))),
    }));
  }
  const result = await build({
    configFile: false,
    plugins: [
      {
        name: "cirrus-study-data",
        enforce: "pre",
        transform(code, id) {
          // Share the original cruise picture, control deflections and sensor
          // invalidation rules without importing either canvas renderer.
          if (/\/aircraft\/(sr20|sr22t)\/displays\.ts$/.test(id)) return code + "\nexport { flight as studyFlight };";
        },
      },
    ],
    define: { __ENGINE_PRESETS__: JSON.stringify(presets) },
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
  const program = runInNewContext(code + ";Study", {}, { timeout: 10000 });
  await writeFile(resolve(output, "solver.js"), code);
  const notices = await Promise.all(
    ["LICENSE", "node_modules/zustand/LICENSE"].map((file) => readFile(resolve(root, file), "utf8")),
  );
  await writeFile(resolve(output, "Acknowledgments.txt"), "Airplane Systems\n" + notices.join("\nZustand\n"));
  return program;
}
