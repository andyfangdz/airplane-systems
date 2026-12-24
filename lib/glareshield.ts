/**
 * Padded glareshield and the instrument panel inside it. A lip arches over the panel and down its sides, and a cover runs
 * forward from the lip to the windshield. The panel stops inside the lip, so its corners can't show above the cover.
 */
import * as THREE from "three";
import type { fuselage } from "./geometry";

type Fuse = Pick<ReturnType<typeof fuselage>, "ring">;
type Point = [z: number, y: number];

export interface GlareshieldSpec {
  fuse: Fuse;
  /** The middle of the lip from the centreline outboard and down. */
  lip: Point[];
  /** Half the lip's thickness. */
  pad: number;
  /** The lip's rounded aft edge, and where it ends ahead of the panel. */
  aft: number;
  root: number;
  /** Cover ahead of the lip, front last: x station and height on the centreline. */
  cover: readonly (readonly [x: number, top: number])[];
  /** Lower edge of the cover's sides (the lip's own lower end by default). */
  coverLow?: number;
  /** Fall of the cover off the centreline: height = −crown·z². */
  crown: number;
  /** The panel's aft face, thickness and lower edge, and the share of the cabin section it fills below the lip. */
  panel: { x: number; depth: number; bottom: number; fill: number };
}

const lipCurve = (lip: Point[]) =>
  new THREE.CatmullRomCurve3(
    [...lip.slice(1).reverse(), ...lip.map(([z, y]): Point => [-z, y])].map(([z, y]) => new THREE.Vector3(0, y, z)),
    false,
    "centripetal",
  );

/** Points of the cabin section at x, below `top` and above the cover's lower edge, evenly spaced from +z to −z. */
function coverSection(
  { fuse, crown, lip, coverLow = lip.at(-1)![1] }: GlareshieldSpec,
  x: number,
  top: number,
  n: number,
) {
  const half = fuse
    .ring(x, 0.985, 720)
    .filter((p) => p.z >= 0 && p.y >= coverLow)
    .map((p) => new THREE.Vector2(p.z, Math.min(p.y, top - crown * p.z * p.z)))
    .sort((a, b) => Math.atan2(b.x, b.y - coverLow) - Math.atan2(a.x, a.y - coverLow));
  const outline = [...half, ...half.toReversed().map((p) => new THREE.Vector2(-p.x, p.y))];
  const lengths = [0];
  for (let i = 1; i < outline.length; i++) lengths.push(lengths[i - 1] + outline[i].distanceTo(outline[i - 1]));
  const points: THREE.Vector3[] = [];
  for (let i = 0, k = 1; i < n; i++) {
    const s = (lengths.at(-1)! * i) / (n - 1);
    while (k < lengths.length - 1 && lengths[k] < s) k++;
    const span = lengths[k] - lengths[k - 1];
    const p = outline[k - 1].clone().lerp(outline[k], span ? (s - lengths[k - 1]) / span : 0);
    points.push(new THREE.Vector3(x, p.y, p.x));
  }
  return points;
}

/** Half width of the cabin section at x, by height. */
function halfWidth(fuse: Fuse, x: number) {
  const side = fuse
    .ring(x, 0.98, 720)
    .filter((p) => p.z > 0)
    .sort((a, b) => a.y - b.y);
  return (y: number) => {
    const k = THREE.MathUtils.clamp(
      side.findIndex((p) => p.y >= y),
      1,
      side.length - 1,
    );
    const [a, b] = [side[k - 1], side[k]];
    return THREE.MathUtils.lerp(a.z, b.z, THREE.MathUtils.clamp((y - a.y) / (b.y - a.y || 1), 0, 1));
  };
}

export function glareshieldGeo(spec: GlareshieldSpec) {
  const { aft, root, pad } = spec;
  // Lip section, [x, offset outward from its middle], from the panel around the rounded aft edge.
  const section = [
    [root, -pad],
    [aft + 0.016, -pad],
    [aft + 0.006, -0.75 * pad],
    [aft, -0.3125 * pad],
    [aft, 0.3125 * pad],
    [aft + 0.006, 0.75 * pad],
    [aft + 0.016, pad],
    // Full thickness over the panel, before the cover falls away.
    [root, pad],
  ];
  const wall = halfWidth(spec.fuse, root);
  const n = 97;
  const lip = lipCurve(spec.lip);
  const cover = spec.cover.map(([x, top]) => coverSection(spec, x, top, n));
  const xyz: number[] = [];
  const index: number[] = [];
  const width = section.length + cover.length;
  for (let i = 0; i < n; i++) {
    const p = lip.getPointAt(i / (n - 1));
    const d = lip.getTangentAt(i / (n - 1));
    // The curve runs from +z to −z, so this points away from the displays.
    for (const [x, r] of section) {
      const y = p.y - d.z * r;
      const z = p.z + d.y * r;
      xyz.push(x, y, x === root && r > 0 ? THREE.MathUtils.clamp(z, -wall(y), wall(y)) : z);
    }
    for (const row of cover) xyz.push(...row[i].toArray());
    if (i === n - 1) break;
    for (let j = 0; j < width - 1; j++) {
      const a = i * width + j;
      index.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
    }
  }
  // Close the two lower ends.
  for (let j = 1; j < width - 1; j++) {
    const end = (n - 1) * width;
    index.push(0, j + 1, j, end, end + j, end + j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((xyz.length / 3) * 2), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The full-width lower panel, and above it only what the lip surrounds. */
export function lippedPanelGeo({ fuse, lip: points, panel }: GlareshieldSpec) {
  const { bottom, depth } = panel;
  const low = points.at(-1)![1];
  const lower = fuse
    .ring(panel.x + depth, panel.fill, 144)
    .filter((p) => p.y > bottom && p.y < low)
    .map((p) => new THREE.Vector2(p.z, p.y));
  const right = lower.filter((p) => p.x > 0).sort((a, b) => a.y - b.y);
  const wall = (y: number) => {
    const k = right.findIndex((p) => p.y >= y);
    const [a, b] = k > 0 ? [right[k - 1], right[k]] : k === 0 ? [right[0], right[1]] : [right.at(-2)!, right.at(-1)!];
    return new THREE.Vector2(THREE.MathUtils.lerp(a.x, b.x, (y - a.y) / (b.y - a.y)), y);
  };
  const side = [wall(bottom), ...right, wall(low)];
  const lip = lipCurve(points);
  // The panel meets the middle of the lip, whose lower face covers its edge.
  const arch = Array.from({ length: 73 }, (_, i) => lip.getPointAt(i / 72)).map((p) => new THREE.Vector2(p.z, p.y));
  const outline = [...side, ...arch, ...side.toReversed().map((p) => new THREE.Vector2(-p.x, p.y))];
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  // ExtrudeGeometry's x becomes −z. The outline is symmetric, so only the station needs moving.
  return g.translate(panel.x, 0, 0);
}
