import { CircleGeometry, Quaternion, Shape, Path, ShapeGeometry, Vector2 } from "three";
import { cutCowlInlets, inletContour, type CowlInlet } from "@/lib/cowl";
import { cyl, loft, mergeGeos, tubeGeo } from "@/lib/geometry";
import { V, toVec3, type Vec3 } from "@/lib/math";
import { COWL_INLETS } from "../cowl-inlets";
import { sidePaintUV } from "@/lib/livery";
import { COWL_FACE_JOIN, FUSE, FW, OIL_ACCESS, SK, fRing, onSkin } from "./geometry";

// Rounded nose bowl joining the larger cowl section to the spinner backplate.
const faceStation = (r: number) => COWL_FACE_JOIN + 0.074 * Math.max(0, 1 - r ** 4) ** 0.58;
export function cowlFace() {
  const rings = [1, 0.998, 0.988, 0.969, 0.943, 0.908, 0.864, 0.81, 0.735, 0.64, 0.52, 0.36, 0.05].map((r) =>
    fRing(COWL_FACE_JOIN, r, 40).map((p) => V(faceStation(r), p.y, p.z)),
  );
  const inlets = COWL_INLETS.da40.slice(0, 2).map((i) => ({ ...i, width: i.width * 1.16, height: i.height * 1.16 }));
  return cutCowlInlets(sidePaintUV(loft(rings, { caps: false }), SK), [
    ...inlets,
    { y: 0, z: 0, width: 0.168 / 0.45, height: 0.168 / 0.45, exponent: 2, minX: COWL_FACE_JOIN },
  ]);
}

function faceX(y: number, z: number) {
  const { cy, hh } = FUSE.fus(COWL_FACE_JOIN);
  let lo = Math.abs(y - cy) / hh,
    hi = 1;
  for (let i = 0; i < 16; i++) {
    const r = (lo + hi) / 2;
    if (r * onSkin(COWL_FACE_JOIN, cy + (y - cy) / r, 1, 1).z < Math.abs(z)) lo = r;
    else hi = r;
  }
  return faceStation((lo + hi) / 2);
}

/** Molded return around each upper throat. The first ring blends into the front face. */
export function upperInletLip(inlet: CowlInlet) {
  const contour = inletContour(inlet);
  return loft(
    [
      [1.16, 0],
      [1.1, 0.006],
      [1.045, 0.0075],
      [1.005, 0.004],
      [1, -0.002],
    ].map(([scale, dx]) =>
      contour.map(([y, z]) => {
        const yy = inlet.y + (y - inlet.y) * scale,
          zz = inlet.z + (z - inlet.z) * scale;
        return V(faceX(yy, zz) + dx, yy, zz);
      }),
    ),
    { caps: false },
  );
}
export function upperInletDuct(inlet: CowlInlet) {
  const contour = inletContour(inlet);
  return loft(
    [
      [0, 1, 0],
      [0.018, 0.97, 0],
      [0.071, 1.02, 0.004],
      [0.145, 1.12, 0.012],
    ].map(([depth, scale, rise]) =>
      contour.map(([y, z]) =>
        V(faceX(y, z) - 0.002 - depth, inlet.y + (y - inlet.y) * scale + rise, inlet.z + (z - inlet.z) * scale),
      ),
    ),
    { caps: false },
  );
}

// The split rises to the moulded intake shoulders near the spinner (AMM 71-10-00, Fig. 1).
function splitPoint(side: number, t: number) {
  return onSkin(COWL_FACE_JOIN - t * (COWL_FACE_JOIN - FW - 0.04), 0.014 + 0.045 * Math.exp(-5 * t), side, 1.003);
}
export function cowlJoint(side: number) {
  return tubeGeo(
    Array.from({ length: 22 }, (_, i) => toVec3(splitPoint(side, i / 21))),
    0.0018,
  );
}
export function cowlFasteners(side: number) {
  // Low-profile Camloc heads above the side split and around the aft attachment flange.
  const sideStuds = [0.045, 0.2, 0.42, 0.65, 0.87].map((t) => {
    const p = splitPoint(side, t);
    return onSkin(p.x, p.y + 0.012, side, 1.005);
  });
  const rearStuds = [0.34, 0.74, 1.24].map((a) => {
    const angle = side > 0 ? a : Math.PI - a;
    return fRing(FW + 0.052, 1.004, 1, angle, angle, false)[0];
  });
  return mergeGeos(
    [...sideStuds, ...rearStuds].map((p) => {
      const { cy, hw, hh } = FUSE.fus(p.x);
      const normal = V(0, (p.y - cy) / hh ** 2, p.z / hw ** 2).normalize();
      return cyl(0.0043, 0.0018, "y", 12)
        .applyQuaternion(new Quaternion().setFromUnitVectors(V(0, 1, 0), normal))
        .translate(p.x, p.y, p.z);
    }),
  );
}

/** Circular hinged oil door over the filler. Project the plate and its rim onto the upper cowl. */
export function oilDoorPoint(dx: number, dz: number) {
  const x = OIL_ACCESS.x + dx,
    z = OIL_ACCESS.z + dz;
  let lo = FUSE.fus(x).cy,
    hi = FUSE.topY(x);
  for (let i = 0; i < 22; i++) {
    const y = (lo + hi) / 2;
    if (onSkin(x, y, -1, 1).z < z) lo = y;
    else hi = y;
  }
  return V(x, (lo + hi) / 2 + 0.0018, z);
}
export function oilDoor() {
  const g = new CircleGeometry(OIL_ACCESS.radius + 0.0007, 64),
    p = g.attributes.position;
  const origin = oilDoorPoint(0, 0);
  for (let i = 0; i < p.count; i++) {
    const v = oilDoorPoint(p.getX(i), -p.getY(i)).sub(origin);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
export function oilDoorHardware() {
  const stud = oilDoorPoint(0.054, 0).sub(oilDoorPoint(0, 0));
  return cyl(0.005, 0.002).translate(stud.x, stud.y + 0.001, stud.z);
}
export function oilDoorFrame() {
  const rim = Array.from({ length: 49 }, (_, i) =>
    toVec3(oilDoorPoint(0.071 * Math.cos((i * Math.PI) / 24), 0.071 * Math.sin((i * Math.PI) / 24))),
  );
  const hinge = oilDoorPoint(-0.066, 0);
  return mergeGeos([tubeGeo(rim, 0.0014), cyl(0.0032, 0.03, "z").translate(hinge.x, hinge.y + 0.002, hinge.z)]);
}

// Relative positions in the right inlet viewed from the nose. Each entry gives
// the offsets, lip radii and finish, then depth and deflection at the back of the duct.
export const RIGHT_PICKUPS = [
  {
    id: "cylinders",
    name: "Cylinder cooling plenum mouth",
    offset: [0.027, -0.005],
    radii: [0.049, 0.023],
    color: "#77797A",
    outlet: [0.078, 0.043, -0.027],
  },
  {
    id: "alternator",
    name: "Alternator cooling pickup",
    offset: [-0.014, -0.021],
    radii: [0.009, 0.009],
    color: "#A09C91",
    outlet: [0.057, -0.019, -0.012],
  },
  {
    id: "battery",
    name: "Battery cooling pickup",
    offset: [-0.014, 0.001],
    radii: [0.009, 0.009],
    color: "#A09C91",
    outlet: [0.057, -0.011, 0.017],
  },
  {
    id: "heater",
    name: "Cabin heat pickup",
    offset: [-0.035, -0.011],
    radii: [0.024, 0.012],
    color: "#A46E53",
    outlet: [0.065, -0.033, -0.003],
  },
  {
    id: "oil",
    name: "Oil cooler inlet passage",
    offset: [-0.009, 0.044],
    radii: [0.013, 0.028],
    color: "#65615B",
    outlet: [0.06, -0.03, 0.004],
  },
] as const;
const adaptorX = (inlet: CowlInlet) => faceX(inlet.y, inlet.z) - 0.052;
export function pickupOutlet(id: (typeof RIGHT_PICKUPS)[number]["id"]) {
  const inlet = COWL_INLETS.da40[0];
  const {
    offset: [dy, dz],
    outlet: [depth, rise, drift],
  } = RIGHT_PICKUPS.find((p) => p.id === id)!;
  return [adaptorX(inlet) + 0.005 - depth, inlet.y + dy + rise, inlet.z + dz + drift] satisfies Vec3;
}
export function inletDistributor(inlet: CowlInlet) {
  const plate = new Shape(inletContour(inlet).map(([y, z]) => new Vector2(-z, y)));
  for (const {
    offset: [dy, dz],
    radii: [w, h],
  } of RIGHT_PICKUPS) {
    const hole = new Path();
    hole.absellipse(-inlet.z - dz, inlet.y + dy, w * 0.84, h * 0.84, 0, 2 * Math.PI, true, 0);
    plate.holes.push(hole);
  }
  return new ShapeGeometry(plate, 24).rotateY(Math.PI / 2).translate(adaptorX(inlet), 0, 0);
}

/** Return lips flare into the accessory takeoffs visible inside the RH inlet, XLS Intro slide 23. */
export function inletPickup(inlet: CowlInlet, pickup: (typeof RIGHT_PICKUPS)[number]) {
  const {
    offset: [dy, dz],
    radii: [width, height],
    outlet: [depth, rise, drift],
  } = pickup;
  const x = adaptorX(inlet) + 0.005;
  return loft(
    [
      [0.8, -depth, 1],
      [0.81, -depth * 0.73, 0.49],
      [0.83, -depth * 0.36, 0.1],
      [0.84, 0, 0],
      [0.96, 0.002, 0],
      [1, 0, 0],
      [1, -0.01, 0],
    ].map(([scale, dx, bend]) =>
      Array.from({ length: 32 }, (_, i) => {
        const a = (-i * Math.PI) / 16;
        return V(
          x + dx,
          inlet.y + dy + bend * rise + height * scale * Math.sin(a),
          inlet.z + dz + bend * drift + width * scale * Math.cos(a),
        );
      }),
    ),
    { caps: false },
  );
}
