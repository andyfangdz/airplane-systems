/** Geometry and motion of the early G6 console. The reference fixes relative
 * locations, not surveyed clearance dimensions. Keep the simulator state isolated. */
import { Box3, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import { BREAKERS } from "@/aircraft/sr20/electrical-installation";
import { FLOWS } from "@/aircraft/sr20/flows";
import { AB, FUSE } from "@/aircraft/sr20/geometry";
import { CAT } from "@/aircraft/sr20/parts";
import { STACK } from "@/aircraft/sr20/parts/cabin";
import { FUEL_SELECTOR } from "@/aircraft/sr20/parts/fuel";
import { useSR20 } from "@/aircraft/sr20/store";
import { SYS } from "@/aircraft/sr20/systems";
import { namedPart, partBounds, points, worldGeometry } from "./placement-helpers";

const saved = useSR20.getState();
afterEach(() => {
  useSR20.setState(saved);
});
const part = (name: string) => namedPart(CAT, name);
const bounds = (name: string) => partBounds(part(name));

it("puts the selector ahead of the armrest and over the two feeds and outlet (POH Figs 7-7 and 7-9)", () => {
  const selector = bounds("Fuel selector valve");
  const armrest = bounds("Armrest: egress hammer & hour meters");
  expect(selector.min.x).toBeGreaterThan(armrest.max.x);
  expect(selector.max.x).toBeLessThan(bounds("Power lever").min.x);
  expect(bounds("BOOST PUMP switch").max.z).toBeLessThan(selector.min.z);
  expect(selector.containsPoint(new Vector3(...FUEL_SELECTOR))).toBe(true);
  const valveBox = bounds("Selector valve enclosure").getCenter(new Vector3());
  expect(valveBox.x).toBeCloseTo(FUEL_SELECTOR[0]);
  expect(valveBox.z).toBeCloseTo(FUEL_SELECTOR[2]);
  for (const key of ["fuelL", "fuelR", "fuelMain"]) {
    const line = FLOWS.find((f) => f.key === key)!;
    expect(line.pts.at(key === "fuelMain" ? 0 : -1)).toEqual(FUEL_SELECTOR);
  }
  for (const name of ["HOBBS hour meter", "FLIGHT hour meter", "Emergency egress hammer"]) {
    expect(armrest.containsBox(bounds(name)), name).toBe(true);
  }
});

it("keeps the glareshield clear of both screens from the avionics view and from 30 cm above it", () => {
  const shield = new Mesh(worldGeometry(part("Glareshield")), new MeshBasicMaterial({ side: DoubleSide }));
  const eye = new Vector3(...SYS.find((s) => s.id === "avionics")!.cam[0]);
  try {
    // The lit screens drawn by Airplane.tsx, 0.211 × 0.158 m.
    for (const [name, z] of [
      ["PFD", -0.24],
      ["MFD", 0.053],
    ] as const)
      for (const up of [0, 0.15, 0.3])
        for (let i = -6; i <= 6; i++)
          for (let j = -6; j <= 6; j++) {
            const from = eye.clone().setY(eye.y + up);
            const to = new Vector3(2.275, 0.1 + (0.079 * i) / 6, z + (0.1055 * j) / 6);
            const ray = new Raycaster(from, to.clone().sub(from).normalize(), 0, from.distanceTo(to));
            expect(ray.intersectObject(shield), `${name} ${i},${j} from ${up} m up`).toHaveLength(0);
          }
  } finally {
    shield.geometry.dispose();
    shield.material.dispose();
  }
});

it("selects the flap detent immediately, independently of aircraft power and flap travel (POH 7-23)", () => {
  const knob = part("FLAPS switch");
  const pump = part("BOOST PUMP switch");
  const mesh = new Mesh(undefined, new MeshBasicMaterial());
  try {
    for (const cmd of [100, 0, 50, 0] as const) {
      saved.update((s) => {
        s.flaps.cmd = cmd;
        s.fuel.boost = cmd === 100;
      });
      knob.anim!(mesh, 0);
      const lamp = CAT.parts.filter((p) => p.name === "Flap position light")[[0, 50, 100].indexOf(cmd)];
      // Project back onto the sloping panel, comparing against the indicator
      // positions rather than comparing world heights at different depths.
      const normal = new Vector3(...STACK.at(0, 1, 0)).sub(new Vector3(...STACK.at(0, 0, 0)));
      const delta = mesh.position.clone().sub(new Vector3(...lamp.pos!));
      expect(delta.dot(new Vector3(normal.y, -normal.x, 0))).toBeCloseTo(0, 6);
      expect(delta.z).toBeLessThan(0);
      pump.anim!(mesh, 0);
      expect(mesh.rotation.z < 0).toBe(cmd === 100);
    }
  } finally {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it("links one pull knob to each modeled breaker and leaves adjacent knobs seated (POH Fig 7-11)", () => {
  const buttons = CAT.parts.filter((p) => p.id.includes("parts.electrical.breaker-button"));
  expect(buttons).toHaveLength(Object.keys(BREAKERS).length);
  const panel = bounds("Circuit breaker panel");
  const mesh = new Mesh(undefined, new MeshBasicMaterial());
  try {
    saved.update((s) => {
      s.cb[BREAKERS.flaps.label] = true;
    });
    for (const breaker of Object.values(BREAKERS)) {
      const button = part(breaker.label + " circuit breaker");
      expect(partBounds(button).intersectsBox(panel)).toBe(true);
      button.anim!(mesh, 0);
      expect(mesh.position.z < button.pos![2]).toBe(breaker === BREAKERS.flaps);
    }
  } finally {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it("mounts the extinguisher horizontally above the carpet, outboard of the pedals (POH 7-94)", () => {
  const bottle = bounds("Fire extinguisher");
  const span = bottle.getSize(new Vector3());
  expect(span.x).toBeGreaterThan(2 * Math.max(span.y, span.z));
  const geometry = worldGeometry(part("Fire extinguisher"));
  try {
    for (const v of points(geometry)) {
      const { cy } = FUSE.fus(v.x);
      const wall = FUSE.onSkin(v.x, cy + (v.y - cy) / 0.9, -1, 1).z * 0.9;
      expect(v.z).toBeGreaterThan(wall);
    }
  } finally {
    geometry.dispose();
  }
  expect(bottle.min.y).toBeGreaterThan(bounds("Cabin floor covering").max.y);
  const pedals = CAT.parts.filter((p) => p.name === "Rudder pedal / toe brake");
  const pedalArea = pedals.reduce((b, p) => b.union(partBounds(p)), new Box3());
  expect(bottle.max.z).toBeLessThan(pedalArea.min.z);
  const bracket = CAT.parts.find((p) => p.id.endsWith("parts.cabin.extinguisher-mount"))!;
  const mount = partBounds(bracket);
  expect(mount.intersectsBox(bottle)).toBe(true);
  expect(mount.min.y).toBeGreaterThan(bounds("Cabin floor covering").max.y);
  const mid = bottle.getCenter(new Vector3());
  const { cy } = FUSE.fus(mid.x);
  expect(mount.min.z).toBeLessThanOrEqual(0.9 * FUSE.onSkin(mid.x, cy + (mid.y - cy) / 0.9, -1, 1).z);
});

it("joins one inspectable lap belt to each front buckle (POH 7-29–30)", () => {
  const belts = CAT.parts.filter((p) => p.id.includes("front-lap-"));
  const buckles = CAT.parts.filter((p) => p.id.includes("front-restraint-buckle"));
  expect(belts).toHaveLength(2);
  expect(buckles).toHaveLength(2);
  expect(belts.filter((p) => p.pin)).toHaveLength(1);
  for (const belt of belts) expect(belt.name).toBe("Front lap restraint");
  for (const buckle of buckles)
    expect(belts.filter((belt) => partBounds(belt).intersectsBox(partBounds(buckle)))).toHaveLength(1);
});

it("keeps seat cushions and headrests inside the cabin profile (POH 7-28–30)", () => {
  const seats = CAT.parts.filter(
    (p) =>
      p.id.includes("-upholstery") ||
      p.name === "Pilot seat" ||
      p.name === "Front passenger seat" ||
      p.name?.startsWith("Rear seat"),
  );
  expect(seats.length).toBeGreaterThanOrEqual(11);
  for (const seat of seats) {
    const g = worldGeometry(seat);
    try {
      expect(
        points(g).find((p) => !FUSE.inside(p, 0.002)),
        seat.id,
      ).toBeUndefined();
    } finally {
      g.dispose();
    }
  }
});

it("closes the baggage compartment ahead of the equipment bay in solid view (POH 7-27, Fig 7-20)", () => {
  const trim = part("Baggage bulkhead lining");
  expect(trim.fairing).toBe(true);
  const mesh = new Mesh(worldGeometry(trim), new MeshBasicMaterial());
  try {
    for (const z of [-0.23, 0, 0.23])
      for (const y of [-0.13, 0.12, 0.28]) {
        const ray = new Raycaster(new Vector3(0.04, y, z), new Vector3(-1, 0, 0));
        const hit = ray.intersectObject(mesh)[0];
        expect(hit?.point.x).toBeGreaterThan(AB);
        expect(hit?.point.x).toBeLessThan(-0.44);
      }
  } finally {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
