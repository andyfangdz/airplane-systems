import { expect, it } from "vitest";
import { canopySeams } from "@/aircraft/cirrus/Parachute";

it("canopy seams stay on the canopy's facets instead of cutting under them", () => {
  const R = 3;
  const seams = canopySeams(R).getAttribute("position");
  for (let i = 0; i < seams.count; i++)
    expect(Math.hypot(seams.getX(i), seams.getY(i), seams.getZ(i))).toBeCloseTo(R + 0.02, 5);
  // Each segment spans one facet, so its midpoint dips no further than the canopy's own edge does.
  const facetDip = (R + 0.02) * Math.cos(Math.PI / 32);
  for (let i = 0; i < seams.count; i += 2) {
    const mid = (get: (n: number) => number) => (get(i) + get(i + 1)) / 2;
    const r = Math.hypot(
      mid((n) => seams.getX(n)),
      mid((n) => seams.getY(n)),
      mid((n) => seams.getZ(n)),
    );
    expect(r).toBeGreaterThanOrEqual(facetDip - 1e-6);
  }
});
