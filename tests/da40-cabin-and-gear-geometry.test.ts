import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { expect, it } from "vitest";
import { GROUND_Y, OIL_ACCESS, fs, onSkin } from "@/aircraft/da40/geometry";
import {
  CANOPY_HINGE,
  CANOPY_SHELL,
  CAT,
  CASTER_LIMIT_DEG,
  DOOR_HINGE,
  DOOR_SHELL,
  NOSE_CASTER,
  NOSE_GEAR,
} from "@/aircraft/da40/parts";
import type { Vec3 } from "@/lib/math";
import { TOW_SOCKET } from "@/aircraft/da40/gear-geometry";
import { useDA40 } from "@/aircraft/da40/store";

const named = (name: string) => CAT.parts.find((p) => p.name === name)!;

it("fits each main fairing around its own spring, brake and mounting plate (AMM 32-10-00 Fig. 2)", () => {
  const pants = CAT.parts.filter((p) => p.name === "Wheel fairing");
  expect(pants).toHaveLength(2);
  for (const pant of pants) {
    const shell = pant.geo(),
      bvh = new MeshBVH(shell);
    try {
      const names = ["Main gear leg (spring steel)", "Disc brake (Cleveland 30-239)", "Wheel fairing mounting plate"];
      const checked: string[] = [];
      for (const part of CAT.parts.filter((p) => names.includes(p.name ?? ""))) {
        const geo = part.geo();
        try {
          geo.computeBoundingSphere();
          if (Math.sign((part.pos?.[2] ?? 0) + geo.boundingSphere!.center.z) !== Math.sign(pant.pos![2])) continue;
          checked.push(part.name!);
          const delta = new THREE.Vector3(...(part.pos ?? [0, 0, 0])).sub(new THREE.Vector3(...pant.pos!));
          const contact = bvh.bvhcast(new MeshBVH(geo), new THREE.Matrix4().makeTranslation(delta), {
            // The shared airfoil has coincident trailing-edge vertices. Only faces have area.
            intersectsTriangles: (a, b) => a.getArea() > 1e-12 && b.getArea() > 1e-12 && a.intersectsTriangle(b),
          });
          expect(contact, part.id).toBe(false);
        } finally {
          geo.dispose();
        }
      }
      expect(checked.sort()).toEqual(names.sort());
    } finally {
      shell.dispose();
    }
  }
});

it("keeps the fork and fixed strut clear of the nose fairing through its ±30° stops (AMM 32-20-00 p. 1)", () => {
  const fairing = named("Nose wheel fairing"),
    shell = fairing.geo();
  const fork = named("Nose wheel fork").geo(),
    strut = named("Nose gear strut").geo();
  try {
    const bvh = new MeshBVH(shell);
    const fromAxle = new THREE.Matrix4().makeTranslation(new THREE.Vector3(...fairing.pos!).negate());
    expect(bvh.intersectsGeometry(fork, fromAxle)).toBe(false);
    const fromPivot = new THREE.Matrix4().makeTranslation(new THREE.Vector3(...NOSE_CASTER).negate());
    expect(CASTER_LIMIT_DEG).toBe(30);
    for (let angle = -CASTER_LIMIT_DEG; angle <= CASTER_LIMIT_DEG; angle += 5) {
      const strutTransform = fromAxle
        .clone()
        .multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(-angle)))
        .multiply(fromPivot);
      expect(bvh.intersectsGeometry(strut, strutTransform), String(angle)).toBe(false);
    }
  } finally {
    shell.dispose();
    fork.dispose();
    strut.dispose();
  }
});

it("admits the tow bar through both nose fairing sockets (AMM 09-10-00 Fig. 1)", () => {
  const geo = named("Nose wheel fairing").geo();
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  const across = (y: number) =>
    new THREE.Raycaster(new THREE.Vector3(TOW_SOCKET.x, y, -0.3), new THREE.Vector3(0, 0, 1)).intersectObject(mesh);
  try {
    expect(across(TOW_SOCKET.y)).toHaveLength(0);
    const skin = across(TOW_SOCKET.y + TOW_SOCKET.radius * 1.6);
    expect(skin.some((hit) => hit.point.z < 0)).toBe(true);
    expect(skin.some((hit) => hit.point.z > 0)).toBe(true);
    const axle = named("Nose wheel").pos!;
    for (const name of ["Tow-bar sockets", "Nose wheel fork"]) {
      const part = named(name);
      const g = part.geo();
      try {
        const offset = name === "Nose wheel fork" ? axle : [0, 0, 0];
        const pin = new THREE.Raycaster(
          new THREE.Vector3(TOW_SOCKET.x + offset[0], TOW_SOCKET.y + offset[1], -0.3),
          new THREE.Vector3(0, 0, 1),
        );
        expect(pin.intersectObject(new THREE.Mesh(g, mat)), name).toHaveLength(0);
      } finally {
        g.dispose();
      }
    }
  } finally {
    geo.dispose();
    mat.dispose();
  }
});

it("keeps both left wing lamps outboard of the short stall strip (AFM 4A-7, 7-44; N949KC wing)", () => {
  const outer = CAT.parts.find((p) => p.name === "Stall strips" && p.pos![2] < -4)!;
  const g = outer.geo();
  g.computeBoundingBox();
  const stripEnd = outer.pos![2] + g.boundingBox!.min.z;
  g.dispose();
  for (const name of ["Taxi light", "Landing light"]) {
    const lamp = named(name),
      glass = lamp.geo();
    try {
      glass.computeBoundingBox();
      expect(lamp.pos![2] + glass.boundingBox!.max.z).toBeLessThan(stripEnd);
    } finally {
      glass.dispose();
    }
  }
});

it("places one measuring-device bore in the long strip on each wing (AFM 4A-7–8, 7-38)", () => {
  const strips = CAT.parts.filter((p) => p.name === "Stall strips");
  expect(strips).toHaveLength(4);
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  try {
    for (const strip of strips) {
      const g = strip.geo();
      try {
        g.computeBoundingBox();
        const span = g.boundingBox!.getSize(new THREE.Vector3()).z;
        const inner = Math.abs(strip.pos![2]) < 2;
        expect(span).toBeCloseTo(inner ? 0.353 : 0.118, 3);
        const mesh = new THREE.Mesh(g, mat);
        const hits = (z: number) =>
          new THREE.Raycaster(new THREE.Vector3(0.1, -0.012, z), new THREE.Vector3(-1, 0, 0)).intersectObject(mesh);
        expect(hits(0).length === 0).toBe(inner);
        expect(hits(0.004).length).toBeGreaterThan(0);
      } finally {
        g.dispose();
      }
    }
  } finally {
    mat.dispose();
  }
});

it("indexes the pointed end of the selector at LEFT, RIGHT and OFF with its safety lock (AFM 7-33)", () => {
  const prior = useDA40.getState().s.fuel.sel;
  const handle = new THREE.Mesh(),
    lock = new THREE.Mesh();
  try {
    for (const [selection, forward, right] of [
      ["L", 1, -1],
      ["R", 1, 1],
      ["OFF", -1, 1],
    ] as const) {
      useDA40.getState().update((s) => {
        s.fuel.sel = selection;
      });
      named("Fuel selector handle").anim!(handle, 0);
      named("Fuel selector safety catch").anim!(lock, 0);
      const direction = new THREE.Vector3(1, 0, 0).applyQuaternion(handle.quaternion);
      expect([Math.sign(direction.x), Math.sign(direction.z)]).toEqual([forward, right]);
      expect(lock.quaternion.equals(handle.quaternion)).toBe(true);
    }
  } finally {
    useDA40.getState().update((s) => {
      s.fuel.sel = prior;
    });
  }
});

it.each([
  ["Front canopy glazing", CANOPY_SHELL, CANOPY_HINGE, 2.3, 0.21, -1],
  ["Canopy emergency window", CANOPY_SHELL, CANOPY_HINGE, 2.075, 0.1, -1],
  ["Rear door window", DOOR_SHELL, DOOR_HINGE, 3.2, 0.17, -1],
  ["Right rear window", CAT.shells.find((s) => s.name === "Fuselage")!, [0, 0, 0] as Vec3, 3.2, 0.17, 1],
] as const)("%s fills a clear aperture in the closed cabin (AFM 7-17–18)", (name, frame, hinge, station, y, side) => {
  const pane = named(name),
    point = onSkin(fs(station), y, side, 1);
  const ray = new THREE.Raycaster(
    point.clone().add(new THREE.Vector3(0, 0, 0.03 * side)),
    new THREE.Vector3(0, 0, -side),
    0,
    0.06,
  );
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const hits = (spec: typeof frame | typeof pane) => {
    const mesh = new THREE.Mesh(spec.geo(), material);
    mesh.position.fromArray(hinge);
    if ("pos" in spec && spec.pos) mesh.position.add(new THREE.Vector3(...spec.pos));
    mesh.updateMatrixWorld();
    const result = ray.intersectObject(mesh).length;
    mesh.geometry.dispose();
    return result;
  };
  try {
    expect(hits(frame)).toBe(0);
    expect(hits(pane)).toBeGreaterThan(0);
    expect(pane.solidMaterial!().transparent).toBe(true);
    if (name === "Canopy emergency window") expect(hits(named("Front canopy glazing"))).toBe(0);
  } finally {
    material.dispose();
  }
});

it.each([
  ["Main wheel", "Wheel fairing", 0],
  ["Nose wheel", "Nose wheel fairing", NOSE_GEAR[1] + NOSE_CASTER[1]],
] as const)("%s contacts the ground and clears the fairing (AFM 1-7, 7-13)", (wheel, fairing, parentY) => {
  const tyre = named(wheel),
    pant = named(fairing);
  const rubber = tyre.geo(),
    cover = pant.geo();
  try {
    rubber.computeBoundingBox();
    expect(parentY + tyre.pos![1] + rubber.boundingBox!.min.y).toBeCloseTo(GROUND_Y, 5);
    const offset = new THREE.Vector3(...tyre.pos!).sub(new THREE.Vector3(...pant.pos!));
    expect(new MeshBVH(cover).intersectsGeometry(rubber, new THREE.Matrix4().makeTranslation(offset))).toBe(false);
  } finally {
    rubber.dispose();
    cover.dispose();
  }
});

it("opens the oil door over a cutout in the upper skin (AMM 71-10-00 Fig. 1, XLS Intro 5)", () => {
  const prior = useDA40.getState().s.doors.oilOpen;
  const set = (open: boolean | undefined) =>
    useDA40.getState().update((s) => {
      s.doors.oilOpen = open;
    });
  const door = named("Oil-access door"),
    cover = door.geo(),
    shell = CAT.shells.find((p) => p.name === "Fuselage")!.geo();
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const skin = new THREE.Mesh(shell, mat),
    lid = new THREE.Mesh(cover, mat);
  const ray = new THREE.Raycaster(
    new THREE.Vector3(OIL_ACCESS.x, 0.32, OIL_ACCESS.z),
    new THREE.Vector3(0, -1, 0),
    0,
    0.24,
  );
  try {
    expect(ray.intersectObject(skin)).toHaveLength(0);
    set(false);
    door.anim!(lid, 0);
    lid.updateMatrixWorld();
    expect(ray.intersectObject(lid).length).toBeGreaterThan(0);
    set(true);
    door.anim!(lid, 0);
    lid.updateMatrixWorld();
    expect(ray.intersectObject(lid)).toHaveLength(0);
    ray.ray.origin.x += 0.09;
    expect(ray.intersectObject(skin).length).toBeGreaterThan(0);
  } finally {
    set(prior);
    mat.dispose();
    cover.dispose();
    shell.dispose();
  }
});

it("locates paired witness paint beyond the rim face on each wheel (AFM 4A-6/9, XLS Intro 16)", () => {
  const marks = CAT.parts.filter((p) => p.name?.endsWith("tire slip marks"));
  expect(marks).toHaveLength(3);
  for (const mark of marks) {
    const mesh = mark.geo();
    try {
      mesh.computeBoundingBox();
      const bounds = mesh.boundingBox!;
      expect(bounds.max.y).toBeLessThan(0);
      expect(bounds.min.z * bounds.max.z).toBeGreaterThan(0);
      expect(Math.sign(bounds.min.z)).toBe(mark.parent === "caster" ? -1 : Math.sign(mark.pos![2]));
    } finally {
      mesh.dispose();
    }
  }
});
