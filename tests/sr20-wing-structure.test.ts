/** Cirrus SR20 11934-005 Fig 1-1, pp. 7-5/6, 7-61 and 12137-002 ATA 6, 28, 53, 57. */
import { expect, it } from "vitest";
import { Box3, Vector3 } from "three";
import { CAT } from "@/aircraft/sr20/parts";
import { wingP, wY } from "@/aircraft/sr20/geometry";
import { TANK_CHORD, TANK_SPAN } from "@/aircraft/sr20/wing-installation";
import { partBounds } from "./placement-helpers";

const parts = (name: string) => CAT.parts.filter((p) => p.name === name);

it("measures 38.3 ft across the lights and BL 229.5 to the tip skin (POH Fig 1-1, AMM Fig 6-00-2)", () => {
  const tipLights = CAT.parts.filter((p) => p.name?.includes("wingtip: nav"));
  expect(tipLights).toHaveLength(2);
  const bounds = new Box3();
  for (const light of tipLights) bounds.union(partBounds(light));
  expect(bounds.max.z - bounds.min.z).toBeCloseTo(38.3 * 0.3048, 6);
  for (const wing of CAT.shells.filter((s) => /^(Left|Right) wing$/.test(s.name))) {
    const g = wing.geo();
    g.computeBoundingBox();
    expect(Math.max(Math.abs(g.boundingBox!.min.z), g.boundingBox!.max.z)).toBeCloseTo(229.5 * 0.0254, 6);
    g.dispose();
  }
});

it("uses 5.5° dihedral and the flap and aileron spans in AMM 6-00 p. 2 on both sides", () => {
  for (const sign of [-1, 1]) {
    expect((Math.atan((wY(5 * sign) - wY(sign)) / 4) * 180) / Math.PI).toBeCloseTo(5.5, 7);
    for (const [name, feet] of [
      ["flap", 8.8],
      ["ail", 4.7],
    ] as const) {
      const key = name + (sign > 0 ? "R" : "L");
      const g = CAT.surfaces.find((s) => s.key === key)!.geo();
      g.computeBoundingBox();
      expect(g.boundingBox!.getSize(new Vector3()).z).toBeCloseTo(feet * 0.3048, 6);
      g.dispose();
    }
  }
});

it("closes each tank at the spar, separate aft web and end ribs (AMM 28-10, 57-10)", () => {
  const spar = parts("Main spar");
  expect(spar).toHaveLength(1);
  const webs = parts("Aft shear web").map((p) => partBounds(p));
  const ribs = [...parts("Inboard fuel rib"), ...parts("Outboard fuel rib")].map((p) => partBounds(p));
  expect(webs).toHaveLength(2);
  expect(webs.every((b) => b.min.z * b.max.z > 0)).toBe(true);
  expect(ribs).toHaveLength(4);
  const main = partBounds(spar[0]);
  expect(main.min.z).toBeLessThan(-5.5);
  expect(main.max.z).toBeGreaterThan(5.5);
  for (const side of [-1, 1])
    for (const z of TANK_SPAN) {
      const rib = ribs.find((b) => b.containsPoint(wingP(side * z, 0.45)))!;
      expect(main.intersectsBox(rib)).toBe(true);
      expect(webs.filter((b) => b.intersectsBox(rib))).toHaveLength(1);
      for (const xc of TANK_CHORD) expect(rib.distanceToPoint(wingP(side * z, xc))).toBeLessThan(0.001);
    }
});

it("has a separate lamp above each entry step on pre-2901 aircraft (POH 7-61)", () => {
  const lamps = parts("Entry step light"),
    steps = parts("Entry step");
  expect(lamps).toHaveLength(2);
  expect(steps).toHaveLength(2);
  for (const lamp of lamps) {
    const [x, y, z] = lamp.pos!;
    const step = steps.map((p) => partBounds(p)).find((b) => b.min.z * z > 0)!;
    expect(x).toBeGreaterThan(step.min.x);
    expect(x).toBeLessThan(step.max.x);
    expect(y).toBeGreaterThan(step.max.y);
  }
});

it("keeps the 74-inch metal propeller on the spinner axis (POH 2-8, AMM Fig 6-00-2)", () => {
  const spinner = CAT.shells.find((s) => s.name === "Spinner")!.geo();
  spinner.computeBoundingBox();
  const bounds = spinner.boundingBox!;
  expect((5.15 - bounds.max.x) / 0.0254).toBeCloseTo(38.3, 4);
  const hub = parts("Propeller hub / pitch piston")[0].pos!;
  const center = bounds.getCenter(new Vector3());
  expect(center.y).toBeCloseTo(hub[1], 6);
  expect(center.z).toBeCloseTo(hub[2], 6);
  spinner.dispose();
  const blades = parts("Propeller blade");
  expect(blades).toHaveLength(3);
  for (const blade of blades) {
    const g = blade.geo(),
      pos = g.getAttribute("position");
    const radii = Array.from({ length: pos.count }, (_, i) => Math.hypot(pos.getY(i), pos.getZ(i)));
    expect(2 * Math.max(...radii)).toBeCloseTo(74 * 0.0254, 4);
    expect(Math.min(...radii)).toBeLessThan(0.09);
    g.dispose();
  }
});
