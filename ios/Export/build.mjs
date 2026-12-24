import { references } from "./references.mjs";
import { solver } from "./solver.mjs";
import { flights } from "./flights.mjs";
import { engines } from "./engines.mjs";
import { createServer } from "vite";
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import { airplane } from "./aircraft.mjs";

const root = resolve(import.meta.dirname, "../..");
const output = resolve(root, "ios/Library");
await mkdir(output, { recursive: true });
// Assemble models in Node using the same group hierarchy and hinge transforms as the site.
// Browser-only canvas effects have no geometry. Export the tube meshes without particle sprites.
const server = await createServer({
  configFile: false,
  root,
  resolve: { alias: { "@react-three/drei": resolve(import.meta.dirname, "labels.mjs"), "@": root } },
  server: { middlewareMode: true, watch: null, ws: false },
  optimizeDeps: { noDiscovery: true },
  plugins: [
    {
      name: "native-geometry",
      enforce: "pre",
      load(id) {
        // Evaluate the actual door and telescoping stay callbacks at deterministic fractions.
        if (id.endsWith("/aircraft/falcon6x/entry-study.ts"))
          return "let fraction=0; export const entryProgress=()=>fraction, setFraction=t=>fraction=t, useEntryStudy=()=>false";
        if (id.endsWith("/components/fdr/c5-diego-garcia/Terrain.tsx")) return "export function Terrain(){return null}";
        if (id.endsWith("/components/engine/ComponentStage.tsx"))
          return "export function ComponentStage({children}){return children}";
        if (id.endsWith("/components/scene/Part.tsx")) return 'export * from "@/ios/Export/Parts.jsx"';
        if (id.endsWith("/components/scene/Screens.tsx")) return 'export {Screens} from "@/ios/Export/Parts.jsx"';
        if (id.endsWith("/components/scene/LightFX.tsx")) return "export function LightFX(){return null}";
        if (id.endsWith("/components/scene/Flows.tsx"))
          return `
      import {createFlowResource} from "@/lib/scene/flow-resources";
      export function Flows({flows}) {
        return flows.filter(f=>f.tube!==false).map((f,i)=>
          <mesh key={i} geometry={createFlowResource(f,null).tube} userData={{pick:f, concealed:!f.ext}}/>)
      }`;
      },
    },
  ],
});
const load = (path) => server.ssrLoadModule("/" + path);
try {
  const flightModels = await flights(load, output);
  const { program, engines: nativeEngines } = await solver(root, output, load);
  const library = [];
  const { FLEET_META } = await load("aircraft/metas.ts");
  const refs = await references(load);
  for (const meta of FLEET_META) {
    const model = await airplane(meta, load, output);
    for (const system of model.systems) Object.assign(system, refs[model.id][system.id]);
    library.push(model);
  }
  library.push(...(await engines(load, output)));
  library.push(...flightModels);
  for (const model of library)
    if (!nativeEngines.models[model.id])
      for (const system of model.systems) JSON.parse(program.frame(model.id, system.id, 0.01));
  await copyFile(resolve(root, "simulation/layout.generated.ts"), resolve(output, "simulation.layout"));
  await writeFile(resolve(output, "library.json"), JSON.stringify(library));
} finally {
  await server.close();
}
