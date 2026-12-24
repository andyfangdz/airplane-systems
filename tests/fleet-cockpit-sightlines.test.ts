/** Fixed cabin parts stay off the displays as seen from the Avionics view, and every panel stays inside its glareshield. */
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import * as c172s from "@/aircraft/c172s/parts";
import * as c182t from "@/aircraft/c182t/parts";
import * as da40 from "@/aircraft/da40/parts";
import * as m20c from "@/aircraft/m20c/parts";
import * as sr20 from "@/aircraft/sr20/parts";
import * as sr22t from "@/aircraft/sr22t/parts";
import { SYS as c172sSystems } from "@/aircraft/c172s/systems";
import { SYS as c182tSystems } from "@/aircraft/c182t/systems";
import { SYS as da40Systems } from "@/aircraft/da40/systems";
import { SYS as sr20Systems } from "@/aircraft/sr20/systems";
import { SYS as sr22tSystems } from "@/aircraft/sr22t/systems";
import { namedPart, partBounds, worldGeometry } from "./placement-helpers";

const material = new MeshBasicMaterial({ side: DoubleSide });
// Screen centers and half sizes as drawn by each Airplane.tsx.
const SCREENS = {
  sr20: {
    half: [0.079, 0.105],
    centers: [
      [2.275, 0.1, -0.24],
      [2.275, 0.1, 0.053],
    ],
  },
  sr22t: {
    half: [0.079, 0.105],
    centers: [
      [2.275, 0.1, -0.24],
      [2.275, 0.1, 0.053],
    ],
  },
  c172s: {
    half: [0.079, 0.105],
    centers: [
      [2.067, 0.311, -0.254],
      [2.067, 0.311, 0.095],
    ],
  },
  c182t: {
    half: [0.079, 0.105],
    centers: [
      [2.062, 0.293, -0.254],
      [2.062, 0.293, 0.095],
    ],
  },
  da40: {
    half: [0.079, 0.105],
    centers: [
      [1.174, -0.03, -0.26],
      [1.174, -0.03, 0.13],
    ],
  },
} as const;
describe.each([
  { id: "sr20", cat: sr20.CAT, systems: sr20Systems, rise: [0, 0.15, 0.3] },
  { id: "sr22t", cat: sr22t.CAT, systems: sr22tSystems, rise: [0, 0.15, 0.3] },
  { id: "c172s", cat: c172s.CAT, systems: c172sSystems, rise: [0] },
  { id: "c182t", cat: c182t.CAT, systems: c182tSystems, rise: [0] },
  { id: "da40", cat: da40.CAT, systems: da40Systems, rise: [0] },
] as const)("$id cockpit", ({ id, cat, systems, rise }) => {
  it("keeps fixed parts off both displays", () => {
    const eye = new Vector3(...systems.find((s) => s.id === "avionics")!.cam[0]);
    const { half, centers } = SCREENS[id];
    const front = Math.min(...centers.map((c) => c[0])) - 0.02;
    // Moving controls such as the yokes have a parent.
    const meshes = cat.parts
      .filter((p) => !p.parent && !p.ext && partBounds(p).min.x < front && partBounds(p).max.x > eye.x)
      .map((p) => Object.assign(new Mesh(worldGeometry(p), material), { name: p.name ?? p.id }));
    const hits = new Set<string>();
    try {
      for (const [x, y, z] of centers)
        for (const up of rise)
          for (let i = -5; i <= 5; i++)
            for (let j = -5; j <= 5; j++) {
              const from = eye.clone().setY(eye.y + up);
              const to = new Vector3(x - 0.02, y + (half[0] * i) / 5, z + (half[1] * j) / 5);
              const ray = new Raycaster(from, to.clone().sub(from).normalize(), 0, from.distanceTo(to));
              for (const hit of ray.intersectObjects(meshes)) hits.add(hit.object.name);
            }
      expect([...hits]).toEqual([]);
    } finally {
      meshes.forEach((m) => m.geometry.dispose());
    }
  });
});

it.each([
  ["sr20", sr20.CAT, "Windshield diffuser"],
  ["sr22t", sr22t.CAT, "Windshield diffuser"],
  ["c172s", c172s.CAT, null],
  ["c182t", c182t.CAT, "Defroster outlet"],
  ["da40", da40.CAT, null],
  ["m20c", m20c.CAT, null],
] as const)("%s glareshield covers the top of the panel and the defrost outlet", (_, cat, outletName) => {
  const cover = new Mesh(worldGeometry(namedPart(cat, "Glareshield")), material);
  const panel = worldGeometry(namedPart(cat, "Instrument panel"));
  const top = partBounds(namedPart(cat, "Instrument panel")).max;
  try {
    const p = panel.getAttribute("position");
    let count = 0;
    for (let i = 0; i < p.count; i++) {
      const v = new Vector3().fromBufferAttribute(p, i);
      // The last centimetre beside the cabin wall is behind the side lining.
      if (v.y < top.y - 0.06 || Math.abs(v.z) > 0.76 * top.z) continue;
      count++;
      const above = new Raycaster(v.clone().setY(v.y - 0.001), new Vector3(0, 1, 0));
      expect(above.intersectObject(cover).length, v.toArray().join()).toBeGreaterThan(0);
    }
    expect(count).toBeGreaterThan(50);
    if (!outletName) return;
    const outlet = partBounds(cat.parts.find((part) => part.name === outletName)!);
    const z = (outlet.min.z + outlet.max.z) / 2;
    const above = new Raycaster(new Vector3(outlet.min.x, 1, z), new Vector3(0, -1, 0)).intersectObject(cover)[0];
    expect(outlet.max.y - above.point.y).toBeLessThan(0.01);
  } finally {
    cover.geometry.dispose();
    panel.dispose();
  }
});
