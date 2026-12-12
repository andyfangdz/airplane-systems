import { act } from "@react-three/fiber";
import { createElement } from "react";
import { row, sample, writeMesh } from "./mesh.mjs";

const scenes = {
  "piston-cylinder": "PistonCylinderScene",
  carburetor: "CarburetorScene",
  "fuel-injector": "InjectorScene",
  surefly: "Scene",
  governor: "GovernorScene",
  "pitot-static": "PitotStaticScene",
};

export async function engines(load, output) {
  const { mountScene } = await load("tests/engine-mount.ts");
  const { ENGINES } = await load("engines/index.ts");
  const { COMPONENTS } = await load("engines/components/index.ts");
  const engine = (path) => load("components/engine/" + path);
  const { EngineAssemblies } = await engine("EngineScene.tsx");
  const { createEngineSimulation } = await engine("store.ts");
  const { makeMats, dims, XRAY_MATS } = await engine("scene/kit.ts");
  const { layoutFor } = await engine("scene/layout.ts");
  const { groupsFor } = await engine("scene/parts.tsx");
  const { usePartInspectionStore } = await engine("PartInspector.tsx");
  const { initialBench, defaultBenchControls } = await load("engines/components/piston-cylinder/model.ts");
  const library = [];
  for (const spec of [...ENGINES, ...COMPONENTS]) {
    const { id, name, sub, lead } = spec;
    const component = !!scenes[id];
    const sim = createEngineSimulation(component ? ENGINES[0] : spec);
    const live = initialBench();
    const layout = layoutFor(sim.spec);
    const mats = makeMats(layout);
    const groups = component ? [] : groupsFor(spec, layout);
    const element = component
      ? (await engine(id + "/" + scenes[id] + ".tsx")).default({
          sim,
          live,
          controls: defaultBenchControls(),
          labels: false,
        })
      : createElement(EngineAssemblies, { sim, d: dims(spec), mats });
    let inspection;
    function Capture() {
      inspection = usePartInspectionStore();
      return element;
    }
    if (id === "pitot-static") globalThis.document = { createElement: () => ({ getContext: () => null }) };
    const mounted = await mountScene(createElement(Capture));
    try {
      const registered = new Map(inspection.getState().parts.map((p) => [p.getObject(), p]));
      const rows = [];
      mounted.scene.traverseVisible((mesh) => {
        if (
          !mesh.isMesh ||
          mesh.isInstancedMesh ||
          !mesh.geometry.attributes.position?.count ||
          mesh.material.opacity === 0
        )
          return;
        const p = registered.get(mesh);
        let group = mesh.parent;
        while (group && !groups.some((g) => g.id === group.name)) group = group.parent;
        rows.push(
          row(mesh, {
            name: p?.name ?? mesh.name.replaceAll("-", " "),
            note: p?.note ?? "",
            color: mesh.material.color ?? "#afb7bd",
            skin:
              XRAY_MATS.some((k) => mats[k] === mesh.material) ||
              (mesh.material.transparent && mesh.material.opacity < 0.6),
            sys: group ? [group.name] : [],
          }),
        );
      });
      if (!component || id === "piston-cylinder") {
        sample(rows, "cycle", 48, (t) => {
          sim.anim.crank = live.angle = t * 720;
          mounted.frame();
        });
      }
      if (spec.illustratedInstallation) {
        await act(async () => sim.useUi.getState().setView({ blowUp: true }));
        // The spread is a translation per assembly, applied after crank motion.
        sample(rows, "explode", 1, () => mounted.frame(1));
      }
      if (id === "carburetor") {
        const { live: carb } = await engine("carburetor/live.ts");
        for (const [key, field, max] of [
          ["throttle", "throttleDeg", 90],
          ["mixture", "mixture", 1],
          ["heat", "heat", 1],
        ]) {
          sample(rows, key, 10, (t) => {
            carb[field] = t * max;
            mounted.frame();
          });
        }
      }
      if (id === "fuel-injector") {
        for (const field of ["throttle", "mixture"]) {
          sample(rows, field, 10, (t) => {
            sim.useUi.getState().setControls({ [field]: t });
            mounted.frame();
          });
        }
      }
      if (id === "surefly") {
        const { bench } = await engine("surefly/store.ts");
        sample(rows, "turns", 24, (t) => {
          bench.shaft = bench.crank = t * 360;
          mounted.frame();
        });
      }
      if (id === "governor") {
        const { anim, useGov } = await engine("governor/store.ts");
        sample(rows, "governor", 24, (t) => {
          anim.gov = t;
          mounted.frame();
        });
        sample(rows, "crank", 24, (t) => {
          anim.crank = t;
          mounted.frame();
        });
        sample(rows, "lever", 8, (t) => {
          useGov.getState().setControls({ lever: 1 - t });
          mounted.frame();
        });
      }
      await writeMesh(output, id, rows);
      const camera = component ? { ...element.props.camera, target: element.props.target } : layout.camera;
      const cam = [camera.position, camera.target];
      const systems = [{ id: "overview", name: "Overview", blurb: lead }, ...groups].map((g) => ({
        ...g,
        cam,
        color: 0x1b5e88,
      }));
      library.push({
        id,
        name,
        short: name,
        sub: sub ?? spec.model + " · " + spec.rating.hp + " hp",
        doc: spec.doc ?? "",
        category: component ? "Components" : "Engines",
        systems,
      });
    } finally {
      await mounted.unmount();
      sim.dispose();
      if (id === "pitot-static") delete globalThis.document;
    }
  }
  return library;
}
