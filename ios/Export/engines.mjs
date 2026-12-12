import { act } from "@react-three/fiber";
import { createElement } from "react";
import { Quaternion, Vector3 } from "three";
import { row, sample, writeMesh } from "./mesh.mjs";

const scenes = {
  "piston-cylinder": "PistonCylinderScene",
  carburetor: "CarburetorScene",
  "fuel-injector": "InjectorScene",
  surefly: "Scene",
  governor: "GovernorScene",
  "pitot-static": "PitotStaticScene",
};

// A shaft rotates in place. Interpolating its world translation separately from
// its rotation cuts across the arc, making the hub orbit between crank samples.
// Only replace a sampled track when one fixed-axis rotation fits every pose.
function shaftRotation(track) {
  const first = new Quaternion().fromArray(track[0], 3);
  const axis = new Vector3(first.x, first.y, first.z);
  const sinHalf = axis.length();
  if (sinHalf < 1e-6) return;
  axis.normalize();
  const step = 2 * Math.atan2(sinHalf, first.w);
  // Solve d = center - R(center) for the point on the axis nearest the origin.
  const d = new Vector3().fromArray(track[0]);
  const center = new Vector3()
    .crossVectors(axis, d)
    .multiplyScalar(first.w / sinHalf)
    .add(d)
    .multiplyScalar(0.5);
  const q = new Quaternion(),
    actual = new Quaternion(),
    offset = new Vector3();
  for (const [i, pose] of track.entries()) {
    q.setFromAxisAngle(axis, step * (i + 1));
    offset.copy(center).applyQuaternion(q).negate().add(center);
    actual.fromArray(pose, 3);
    if (
      1 - Math.abs(q.dot(actual)) > 1e-12 ||
      offset.distanceToSquared(d.fromArray(pose)) > 1e-14 ||
      pose.slice(7).some((scale) => Math.abs(scale - 1) > 1e-7)
    )
      return;
  }
  return { center: center.toArray(), axis: axis.toArray(), turns: (step * track.length) / (2 * Math.PI) };
}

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
        if (!component) {
          for (const { metadata, motion } of rows) {
            if (!motion.cycle) continue;
            const shaft = shaftRotation(motion.cycle);
            if (!shaft) continue;
            metadata.shaft = shaft;
            delete motion.cycle;
          }
        }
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
