import { createElement as h } from "react";
import { TubeGeometry, Mesh, CatmullRomCurve3, Vector3 } from "three";
import { row, writeMesh, sample } from "./mesh.mjs";

export async function flights(load, output) {
  const { mountScene } = await load("tests/engine-mount.ts");
  const { usePartInspectionStore } = await load("components/engine/PartInspector.tsx");
  const { Airplane } = await load("components/fdr/c5-diego-garcia/C5Scene.tsx");
  const { replay, spec } = await load("components/fdr/c5-diego-garcia/store.ts");
  Object.assign(replay.f, { bank: 0, pitch: 0, gearTravel: 0 });
  let inspection;
  function Capture() {
    inspection = usePartInspectionStore();
    return h(Airplane);
  }
  const c5 = await mountScene(h(Capture));
  const parts = new Map(inspection.getState().parts.map((p) => [p.getObject(), p]));
  const rows = [];
  c5.scene.traverseVisible((m) => {
    if (!m.isMesh) return;
    const p = parts.get(m);
    rows.push(
      row(m, { name: p?.name ?? "", note: p?.note ?? "", sys: [], color: m.material.color, skin: false, role: "c5" }),
    );
  });
  sample(rows, "gear", 1, (v) => {
    replay.f.gearTravel = v;
    c5.frame();
  });
  await writeMesh(output, spec.id, rows);
  await c5.unmount();
  const { Trainer, Farmland, Pylon } = await load("components/maneuvers/PylonScene.tsx");
  const { makePattern, PYLON_X } = await load("maneuvers/eights-on-pylons.ts");
  const { EIGHTS_ON_PYLONS: lesson } = await load("maneuvers/index.ts");
  const scene = await mountScene(
    h(
      "group",
      null,
      h(Farmland),
      ...[-1, 1].map((x) => h(Pylon, { key: x, x: x * PYLON_X, active: false, label: false })),
      h("group", { name: "trainer" }, h(Trainer)),
    ),
  );
  const field = [];
  scene.scene.traverseVisible((m) => {
    if (!m.isMesh) return;
    const trainer = m.parent.parent?.name === "trainer";
    field.push(
      row(m, {
        name: trainer ? "Trainer" : "",
        note: "",
        sys: [],
        color: m.material.color,
        skin: false,
        role: trainer ? "trainer" : undefined,
      }),
    );
  });
  for (const wind of [0, 15]) {
    const pattern = makePattern(wind);
    const pts = Array.from({ length: 301 }, (_, i) => {
      const p = pattern.sample((pattern.duration * i) / 300);
      return new Vector3(p.x, p.altitudeFt / 1000, p.z);
    });
    const path = new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), 400, 0.016, 6));
    field.push(row(path, { name: "", note: "", sys: [], skin: false, color: "#197cba", role: "wind" + wind }));
  }
  await writeMesh(output, lesson.id, field);
  await scene.unmount();
  return [
    [spec, "Flight data", [-100, 78, -115], "1998 · USAF animation · Silent replay"],
    [lesson, "Maneuvers", [1.6, 8.5, 11], lesson.sub],
  ].map(([{ id, name, lead }, category, eye, sub]) => ({
    id,
    name,
    short: name,
    sub,
    doc: "",
    category,
    systems: [
      {
        id: "overview",
        name: "Overview",
        cam: [eye, [0, 0, 0]],
        color: 0x1b5e88,
        blurb:
          id === spec.id
            ? "Flight data from the USAF mishap animation. The recorded airspeed bottoms out at 50 kt."
            : lead,
      },
    ],
  }));
}
