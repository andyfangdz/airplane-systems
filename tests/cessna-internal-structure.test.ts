import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { AF as skyhawk, TANK_BL as skyhawkTank } from "@/aircraft/c172s/geometry";
import { CAT as c172 } from "@/aircraft/c172s/parts";
import { AF as skylane, TANK_BL as skylaneTank } from "@/aircraft/c182t/geometry";
import { CAT as c182 } from "@/aircraft/c182t/parts";
import { FRONT_SPAR, REAR_SPAR } from "@/aircraft/cessna/airframe";
import { V } from "@/lib/math";
import { firstSurfaceSample, partBounds, worldGeometry } from "./placement-helpers";

describe.each([
  { id: "C172S", af: skyhawk, cat: c172, tank: skyhawkTank, stations: [31.38, 65.125] },
  { id: "C182T", af: skylane, cat: c182, tank: skylaneTank, stations: [23.62, 85.96] },
])("$id sheet-metal structure", ({ af, cat, tank, stations }) => {
  const named = (name: string) => cat.parts.filter((p) => p.name === name);

  it("joins the wing webs, roof carry-throughs and attach bolts on both sides (POH 7-5)", () => {
    const bolts = named("Wing attach bolt").map((p) => partBounds(p));
    expect(bolts).toHaveLength(4);
    for (const [roof, wing] of [
      ["Front carry-through spar", "Wing front spar"],
      ["Rear carry-through spar", "Wing rear spar (partial span)"],
    ]) {
      const cabin = partBounds(named(roof)[0]);
      const wings = named(wing).map((p) => partBounds(p));
      expect(wings).toHaveLength(2);
      for (const outboard of wings) {
        expect(cabin.intersectsBox(outboard)).toBe(true);
        expect(bolts.filter((b) => cabin.intersectsBox(b) && outboard.intersectsBox(b))).toHaveLength(1);
      }
    }
  });

  it("fits the open tailcone frames, four mount stringers and floor webs inside the fuselage (MM 6-15-00 Fig. 1)", () => {
    const frames = named("Tailcone bulkhead");
    const stringers = named("Engine mount stringer");
    expect(stringers).toHaveLength(4);
    const mounts = named("Engine mount").map((p) => partBounds(p));
    for (const part of stringers) {
      const bounds = partBounds(part);
      expect(mounts.filter((b) => b.intersectsBox(bounds))).toHaveLength(1);
    }
    for (const part of [
      ...frames,
      ...stringers,
      ...named("Tailcone stringer"),
      ...named("Forward door-post bulkhead"),
      ...named("Main gear bulkhead"),
    ]) {
      const g = worldGeometry(part);
      expect(
        firstSurfaceSample(g, (p) => !af.inFus(p)),
        part.id,
      ).toBeUndefined();
      g.dispose();
    }
    expect(frames.length).toBeGreaterThan(2);
    for (const frame of frames) {
      const g = worldGeometry(frame);
      const x = partBounds(frame).getCenter(new THREE.Vector3()).x;
      const ray = new THREE.Raycaster(V(x + 0.05, af.fus(x).cy, 0), V(-1, 0, 0), 0, 0.1);
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      expect(ray.intersectObject(mesh)).toHaveLength(0);
      mesh.material.dispose();
      g.dispose();
    }
  });

  it("closes each wet bay on its published end ribs and keeps the filler and all five drains over it (MM 12-14-01)", () => {
    expect(tank).toEqual(stations);
    for (const side of [-1, 1]) {
      const liquid = af.wingFuelBay(side, tank);
      liquid.computeBoundingBox();
      const bounds = liquid.boundingBox!;
      const ends = named("Fuel bay end rib")
        .map((p) => partBounds(p))
        .filter((b) => b.max.z * side > 0);
      expect(ends).toHaveLength(2);
      for (const z of [bounds.min.z, bounds.max.z])
        expect(ends.some((rib) => rib.min.z <= z && rib.max.z >= z)).toBe(true);
      const fittings = [
        ...named("Fuel filler cap"),
        ...named("Fuel tank sump drain"),
        ...named("Fuel tank sump quick drain"),
      ].filter((p) => p.pos![2] * side > 0);
      expect(fittings).toHaveLength(6);
      for (const fitting of fittings) {
        const [x, , z] = fitting.pos!;
        const c = (af.wLE(z) - x) / af.wC(z);
        expect(Math.abs(z) / af.Z(1)).toBeGreaterThan(tank[0]);
        expect(Math.abs(z) / af.Z(1)).toBeLessThan(tank[1]);
        expect(c).toBeGreaterThan(FRONT_SPAR);
        expect(c).toBeLessThan(REAR_SPAR);
      }
      liquid.dispose();
    }
  });

  it("keeps all wing members between the skins and leaves passages in intermediate ribs (MM 6-15-00 Fig. 2)", () => {
    const names = [
      "Formed wing rib",
      "Fuel bay intermediate rib",
      "Fuel bay end rib",
      "Wing skin stringer",
      "Wing front spar",
      "Wing rear spar (partial span)",
    ];
    for (const part of names.flatMap(named)) {
      const g = worldGeometry(part);
      expect(
        firstSurfaceSample(g, (p) => {
          const c = (af.wLE(p.z) - p.x) / af.wC(p.z);
          return p.y < af.wingP(p.z, c, -1).y || p.y > af.wingP(p.z, c, 1).y;
        }),
        part.id,
      ).toBeUndefined();
      if (part.name?.startsWith("Fuel bay")) {
        const z = partBounds(part).getCenter(new THREE.Vector3()).z;
        const start = af.wingP(z, 0.47);
        start.z -= 0.02;
        const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        const hits = new THREE.Raycaster(start, V(0, 0, 1), 0, 0.04).intersectObject(mesh);
        expect(hits.length > 0).toBe(part.name === "Fuel bay end rib");
        mesh.material.dispose();
      }
      g.dispose();
    }
  });
});

it("leaves the C172S baggage extension accessible through the FS 108 frame (IPC 53-20-01 Fig. 01)", () => {
  const frame = c172.parts.find((p) => p.name === "Baggage extension frame — FS 108")!;
  const mesh = new THREE.Mesh(worldGeometry(frame), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const fromCabin = (height: number) =>
    new THREE.Raycaster(V(...skyhawk.P3(107, 0, height)), V(-1, 0, 0), 0, 0.06).intersectObject(mesh);
  expect(fromCabin(44)).toHaveLength(0);
  expect(fromCabin(57).length).toBeGreaterThan(0);
  mesh.material.dispose();
  mesh.geometry.dispose();
});
