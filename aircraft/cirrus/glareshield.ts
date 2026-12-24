/**
 * Panel and glareshield of the G6 cabin, shared by the SR20 and SR22T (POH Fig 7-4 and the N594M cockpit photograph).
 * A thin padded lip arches over both displays and down around the outboard vents. The cover runs forward from the lip to
 * the windshield, and the panel stops inside the lip. Outlines are visual fits.
 */
import * as THREE from "three";
import { mergeGeos, type fuselage } from "@/lib/geometry";

type Fuse = Pick<ReturnType<typeof fuselage>, "ring" | "slab">;
type Point = [z: number, y: number];

/** The middle of the lip from the centreline outboard and down. */
const LIP: Point[] = [
  [0, 0.244],
  [0.14, 0.241],
  [0.28, 0.232],
  [0.385, 0.214],
  [0.446, 0.18],
  [0.474, 0.13],
  [0.482, 0.07],
  [0.484, 0.01],
];
const LOW = LIP.at(-1)![1];
/** Half the lip's thickness. */
const PAD = 0.016;
/** Height of the cover ahead of the lip: x station and height on the centreline. It meets the windshield's lower edge. */
const COVER = [
  [2.3, 0.274],
  [2.38, 0.296],
  [2.46, 0.4],
  [2.5, 0.4],
] as const;
/** The cover's height off the centreline. */
const crown = (z: number) => -0.25 * z * z;

const lipCurve = () =>
  new THREE.CatmullRomCurve3(
    [...LIP.slice(1).reverse(), ...LIP.map(([z, y]): Point => [-z, y])].map(([z, y]) => new THREE.Vector3(0, y, z)),
    false,
    "centripetal",
  );

/** Points of the cabin section at x, below `top` and above the lip's lower end, evenly spaced from +z to −z. */
function coverSection(fuse: Fuse, x: number, top: number, n: number) {
  const half = fuse
    .ring(x, 0.985, 720)
    .filter((p) => p.z >= 0 && p.y >= LOW)
    .map((p) => new THREE.Vector2(p.z, Math.min(p.y, top + crown(p.z))))
    .sort((a, b) => Math.atan2(b.x, b.y - LOW) - Math.atan2(a.x, a.y - LOW));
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

export function glareshield(fuse: Fuse) {
  // Lip section, [x, offset outward from its middle], from the panel around the rounded aft edge.
  const section = [
    [2.3, -PAD],
    [2.206, -PAD],
    [2.196, -0.012],
    [2.19, -0.005],
    [2.19, 0.005],
    [2.196, 0.012],
    [2.206, PAD],
  ];
  const n = 97;
  const lip = lipCurve();
  const cover = COVER.map(([x, top]) => coverSection(fuse, x, top, n));
  const xyz: number[] = [];
  const index: number[] = [];
  const width = section.length + cover.length;
  for (let i = 0; i < n; i++) {
    const p = lip.getPointAt(i / (n - 1));
    const d = lip.getTangentAt(i / (n - 1));
    // The curve runs from +z to −z, so this points away from the displays.
    for (const [x, r] of section) xyz.push(x, p.y - d.z * r, p.z + d.y * r);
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

/** Defrost slot let into the cover, with its supply housing below. */
export function defrostSlot() {
  const n = 12;
  const z = (i: number) => (0.42 * i) / n - 0.21;
  const top = Array.from({ length: n + 1 }, (_, i) => new THREE.Vector2(z(i), crown(z(i)) + 0.003));
  const bottom = top.map((p) => new THREE.Vector2(p.x, p.y - 0.008)).reverse();
  const slot = new THREE.ExtrudeGeometry(new THREE.Shape([...top, ...bottom]), { depth: 0.02, bevelEnabled: false });
  slot.rotateY(Math.PI / 2).translate(-0.01, 0, 0);
  return mergeGeos([slot, new THREE.BoxGeometry(0.03, 0.03, 0.1).translate(0, -0.017, 0)]);
}

/** The full-width lower panel, and above it only what the lip surrounds. */
export function instrumentPanel(fuse: Fuse) {
  const lower = fuse
    .ring(2.32, 0.97, 144)
    .filter((p) => p.y > -0.18 && p.y < LOW)
    .map((p) => new THREE.Vector2(p.z, p.y));
  const right = lower.filter((p) => p.x > 0).sort((a, b) => a.y - b.y);
  const wall = (y: number) => {
    const k = right.findIndex((p) => p.y >= y);
    const [a, b] = k > 0 ? [right[k - 1], right[k]] : k === 0 ? [right[0], right[1]] : [right.at(-2)!, right.at(-1)!];
    return new THREE.Vector2(THREE.MathUtils.lerp(a.x, b.x, (y - a.y) / (b.y - a.y)), y);
  };
  const side = [wall(-0.18), ...right, wall(LOW)];
  const lip = lipCurve();
  // The panel meets the middle of the lip, whose lower face covers its edge.
  const arch = Array.from({ length: 73 }, (_, i) => lip.getPointAt(i / 72)).map((p) => new THREE.Vector2(p.z, p.y));
  const outline = [...side, ...arch, ...side.toReversed().map((p) => new THREE.Vector2(-p.x, p.y))];
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth: 0.04, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  // ExtrudeGeometry's x becomes −z. The outline is symmetric, so only the station needs moving.
  return g.translate(2.28, 0, 0);
}
