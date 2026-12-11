/**
 * Visual profiles for the early G6. POH 11934-005 Fig 1-1 and N800KP side view
 * for silhouettes, AMM 32-10-1 / 32-20-1 for the separate fairings. Stations
 * are illustrative offsets from an axle, not dimensions for fabrication.
 */
import * as THREE from "three";
import { loft, mergeGeos } from "@/lib/geometry";
import { V, lerp } from "@/lib/math";

// Fore/aft station, belly, crown, half-width. Broad around the tire and
// narrowing to a cut-off tail. The inboard skirt also covers the main spring.
const profile = [
  [0.31, 0.047, 0.074, 0.012],
  [0.298, 0.008, 0.115, 0.05],
  [0.265, -0.032, 0.159, 0.086],
  [0.21, -0.071, 0.197, 0.119],
  [0.15, -0.094, 0.22, 0.138],
  [0.08, -0.106, 0.233, 0.145],
  [0, -0.11, 0.235, 0.148],
  [-0.08, -0.109, 0.227, 0.147],
  [-0.15, -0.103, 0.212, 0.142],
  [-0.21, -0.092, 0.194, 0.134],
  [-0.3, -0.07, 0.165, 0.119],
  [-0.4, -0.044, 0.132, 0.089],
  [-0.5, -0.019, 0.099, 0.058],
  [-0.58, -0.002, 0.076, 0.028],
  [-0.608, 0.001, 0.07, 0.014],
];

function section([x, bottom, top, radius]: number[], side: number) {
  // Shape the smaller nose fairing before lofting so the end caps and
  // sidewalls are built from the same final sections.
  if (side === 0) {
    x *= 0.91;
    bottom *= 0.99;
    top *= 0.99;
  }
  const width = (sign: number) => radius * (side === 0 ? 0.86 : sign === side ? 1 : 1.48);
  // Start and end on the bottom lip so the closing strip alone spans the tire.
  const rim = Math.min(radius * 0.72, 0.091);
  const arc = Array.from({ length: 33 }, (_, i) => {
    const theta = Math.PI * (i / 24 - 1 / 6);
    const z = -Math.cos(theta);
    // A broader crown over the fork provides room for the two arms.
    const sine = Math.sin(theta);
    const h = side || sine < 0 ? sine : 1 - (1 - sine) ** 1.8;
    return V(x, lerp(bottom, top, (h + 0.5) / 1.5), width(Math.sign(z)) * z);
  });
  return [V(x, bottom, -rim), ...arc, V(x, bottom, rim)];
}

export function wheelPant(side: number) {
  const rings = profile.map((row) => section(row, side));
  const g = loft(rings);
  const n = rings[0].length;
  // Retain the end caps and lips, leaving a real opening in the underside.
  const indices = Array.from(g.index!.array).filter((_, i) => {
    const edge = Math.floor(i / 6);
    const station = Math.floor(edge / n);
    return (
      edge % n !== n - 1 || station >= profile.length - 1 || profile[station][0] > 0.21 || profile[station][0] <= -0.21
    );
  });
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** N800KP's two tapered stripes and aft chevron follow the outboard skin.
 * Interpolate on the same facets as the fairing to avoid a floating decal. */
export function mainPantStripes(side: number) {
  const rows = profile.slice(1);
  const rings = rows.map((row) => section(row, 1));
  const point = (i: number, height: number) => {
    const half = rings[i].slice(17, -1).map((p) => p.clone().setZ(side * p.z));
    const y = lerp(rows[i][1], rows[i][2], height);
    const j = half.findIndex((p) => p.y <= y);
    const a = half[j - 1],
      b = half[j];
    return a.lerp(b, (a.y - y) / (a.y - b.y)).add(V(0, 0, side * 0.002));
  };
  const stripe = (start: number, end: number, a: number, b: number, w0: number, w1: number) =>
    loft(
      rows.slice(start, end + 1).map(([x], i) => {
        const t = (x - rows[start][0]) / (rows[end][0] - rows[start][0]);
        const c = lerp(a, b, t),
          w = lerp(w0, w1, t) / 2;
        const pair = [point(start + i, c - w), point(start + i, c + w)];
        return side > 0 ? pair.reverse() : pair;
      }),
      { closed: false, caps: false },
    );
  return mergeGeos([
    stripe(0, 9, 0.47, 0.72, 0.004, 0.066),
    stripe(1, 10, 0.45, 0.8, 0.003, 0.03),
    stripe(0, 9, 0.24, 0.19, 0.003, 0.07),
    stripe(7, 13, 0.21, 0.87, 0.062, 0.065),
  ]);
}

/** Dished wheel halves, rim seat and central boss, about the lateral axle. */
export function wheelHub(radius: number, width: number) {
  const half = [
    [0.31, 0.51],
    [0.44, 0.51],
    [0.49, 0.38],
    [0.78, 0.32],
    [0.91, 0.42],
    [0.92, 0.47],
    [1.06, 0.47],
    [1.06, 0.4],
    [1, 0.36],
  ];
  const points = [...half, ...half.toReversed().map(([r, z]) => [r, -z]), half[0]];
  return new THREE.LatheGeometry(
    points.reverse().map(([r, z]) => new THREE.Vector2(r * radius, z * width)),
    32,
  ).rotateX(Math.PI / 2);
}
