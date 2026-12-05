import { cutCowlInlets } from "@/lib/cowl";
import { loft } from "@/lib/geometry";
import { V } from "@/lib/math";
import { wingCut, wingP, wingSec } from "./geometry";

// Measured spans on the N949KC X-Plane wing. Register the inner end to the study wing joint.
export const STRIP_SPANS = { inboard: [1.108, 1.461], outboard: [4.337, 4.455] } as const;

export function stallStrip(side: number, section: keyof typeof STRIP_SPANS) {
  const [start, end] = STRIP_SPANS[section];
  const mid = (start + end) / 2;
  const anchor = wingP(side * mid, 0, 0);
  const rows = [start, start + 0.0017, mid, end - 0.0017, end];
  const g = loft(
    rows.map((span, i) => {
      const z = side * span;
      const ring = wingSec(z, 0, wingCut(z));
      const lower = ring.slice((ring.length - 1) / 2);
      // Register both toes to the rendered airfoil facets, including sweep and dihedral.
      return [
        [0.0088, -0.0003],
        [0.0078, 0.00055],
        [0.00045, 0.0075],
        [-0.00045, 0.0075],
        [-0.0078, 0.00055],
        [-0.0088, -0.0003],
      ].map(([offset, relief]) => {
        const y = lower[0].y - 0.016 + offset;
        const j = lower.findIndex((p) => p.y <= y);
        const a = lower[j - 1],
          b = lower[j];
        const skinX = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
        return V(skinX + relief * (i === 0 || i === rows.length - 1 ? 0.42 : 1), y, z).sub(anchor);
      });
    }),
  );
  if (section === "outboard") return g;
  // The upper bevel has the fuel measuring device's locating bore (AFM 7-38).
  // The wing skin forms the bottom of the small recess.
  return cutCowlInlets(g, [{ y: -0.012, z: 0, width: 0.0034, height: 0.0034, exponent: 2, minX: -0.05 }]);
}
