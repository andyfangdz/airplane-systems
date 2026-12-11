/** Open-door views expose the volume below the torso covered by fleet-cabin-routing.
 * Bound the model's trim and pedal travel here. These are not aircraft installation dimensions. */
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { expect, it } from "vitest";
import { FLOWS } from "@/aircraft/sr20/flows";
import { FUSE } from "@/aircraft/sr20/geometry";
import { initialSim } from "@/aircraft/sr20/model";
import { CAT } from "@/aircraft/sr20/parts";
import { ETT, linkPoints, rigPose } from "@/aircraft/sr20/rig";
import { FlowResources } from "@/lib/scene/flow-resources";
import { firstSurfaceSample, namedPart, partBounds, worldGeometry } from "./placement-helpers";

// Test both footwells, including the space aft of the panel leading up to
// the pedals. Stop at the inside of the lining, which is inset by 10%.
function inFootwell({ x, y, z }: Vector3) {
  if (x < 1.53 || x >= 2.515 || y <= -0.51 || y >= (x < 2.242 ? -0.15 : -0.257)) return false;
  const consoleHalf = x < 2.08 ? 0.13 : 0.09;
  if (Math.abs(z) <= consoleHalf) return false;
  const { cy } = FUSE.fus(x);
  return Math.abs(z) < 0.9 * FUSE.onSkin(x, cy + (y - cy) / 0.9, 1, 1).z;
}

it("routes system lines outside both crew footwells, including their full rendered diameters", () => {
  // Only count a protruding connector as enclosed when inside its own hardware.
  const housings = CAT.parts
    .filter((p) =>
      [
        "ELT remote switch (RCPI)",
        "Circuit breaker panel",
        "Kick-plate floor outlet",
        "Alternate static valve",
        "PARK BRAKE handle",
      ].includes(p.name ?? ""),
    )
    .map((p) => partBounds(p).expandByScalar(1e-6));
  const exposed = (p: Vector3) => inFootwell(p) && !housings.some((b) => b.containsPoint(p));
  const hits: string[] = [];
  const resources = new FlowResources(null);
  try {
    for (const { f, tube, curve } of resources.select(FLOWS)) {
      const p = (tube && firstSurfaceSample(tube, exposed)) || curve.getPoints(512).find(exposed);
      if (p)
        hits.push(
          f.key +
            " at " +
            p
              .toArray()
              .map((x) => x.toFixed(3))
              .join(","),
        );
    }
  } finally {
    resources.dispose();
  }
  for (const p of CAT.parts.filter(
    (p) => !p.parent && /cable|harness|wiring|duct|water trap|heat current sensor/i.test(p.name ?? ""),
  )) {
    const g = worldGeometry(p);
    if (firstSurfaceSample(g, exposed)) hits.push(p.name!);
    g.dispose();
  }
  expect(hits).toEqual([]);
});

it("continues the floor and the lower panel to the toe board without covering the pedals", () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const floor = new Mesh(worldGeometry(namedPart(CAT, "Cabin floor covering")), material);
  const trim = namedPart(CAT, "Crew footwell trim");
  expect(trim.fairing).toBe(true);
  const panel = new Mesh(worldGeometry(trim), material);
  const pedals = CAT.parts.filter((p) => p.name === "Rudder pedal / toe brake");
  expect(pedals).toHaveLength(4);
  for (const pedal of pedals) {
    const z = pedal.pos![2];
    const eye = new Vector3(2.32, -0.33, z);
    const ray = (dx: number, dy: number) => new Raycaster(eye, new Vector3(dx, dy, 0));
    expect(ray(0, -1).intersectObject(floor)[0]?.point.y).toBeCloseTo(-0.51, 5);
    expect(ray(0, 1).intersectObject(panel)[0]?.point.y).toBeCloseTo(-0.257, 5);
    const stop = ray(1, 0).intersectObject(panel)[0]?.point.x;
    expect(stop).toBeCloseTo(2.515, 5);
    const b = partBounds(pedal);
    expect(b.max.y).toBeGreaterThan(-0.4);
    expect(b.max.y).toBeLessThan(-0.257);
    for (const yaw of [-1, 1]) {
      const shift = rigPose({ ...initialSim, ctrl: { ...initialSim.ctrl, yaw } }).pedal;
      expect(b.max.x + Math.abs(shift)).toBeLessThan(stop);
    }
  }
  floor.geometry.dispose();
  panel.geometry.dispose();
  material.dispose();
});

it("keeps the elevator torque tube above the kick plates and the drop links rigid through full travel", () => {
  const shaft = partBounds(namedPart(CAT, "Elevator torque tube"));
  expect(shaft.min.y + ETT.c[1]).toBeGreaterThan(-0.257);
  const span = (pitch: number) => {
    const s = { ...initialSim, ctrl: { ...initialSim.ctrl, pitch } };
    const [a, b] = linkPoints(s, rigPose(s)).drop1;
    return a.distanceTo(b);
  };
  const neutral = span(0);
  for (const pitch of [-1, -0.5, 0.5, 1]) expect(span(pitch)).toBeCloseTo(neutral, 6);
});

it("encloses both latch runs behind each door lining and keeps the glazing clear (POH 7-33)", () => {
  for (const [key, side] of [
    ["L", -1],
    ["R", 1],
  ] as const) {
    const assembly = CAT.parts.filter((p) => p.parent === "door:" + key);
    const liner = assembly.find((p) => p.name === "Cabin door lining")!;
    const handle = partBounds(assembly.find((p) => p.name === "Interior cabin door handle")!);
    const mesh = new Mesh(worldGeometry(liner), liner.solidMaterial!());
    expect(liner.fairing).toBe(true);
    const links = assembly.filter(
      (p) => p.name === "Cabin door latch pull cable" || p.name === "Cabin door lower latch linkage",
    );
    expect(links).toHaveLength(2);
    const ray = new Raycaster(new Vector3(1.23, 0.3, 0), new Vector3(0, 0, side));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    for (const link of links) {
      const g = worldGeometry(link);
      const position = g.getAttribute("position");
      const point = new Vector3();
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i);
        if (handle.containsPoint(point)) continue;
        ray.ray.origin.set(point.x, point.y, 0);
        ray.far = Math.abs(point.z);
        expect(ray.intersectObject(mesh).length, link.name).toBeGreaterThan(0);
      }
      g.dispose();
    }
    mesh.geometry.dispose();
  }
});
