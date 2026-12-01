import { expect, it } from "vitest";
import { makePattern, PYLON_X } from "@/maneuvers/eights-on-pylons";

it.each([0, 15] as const)("joins opposite turns with tangent, wings-level legs in %i kt of wind (AFH 7-17)", (wind) => {
  const { duration, starts, sample } = makePattern(wind);
  expect(sample(0).x).toBeCloseTo(0);
  expect(sample(duration).z).toBeCloseTo(0);
  for (const t of starts.slice(1)) {
    const a = sample(t - 1e-7),
      b = sample(t + 1e-7);
    for (const key of ["x", "z", "altitudeFt", "groundspeedKt", "yaw"] as const) expect(a[key]).toBeCloseTo(b[key], 3);
  }
  for (const [i, start] of starts.entries()) {
    const f = sample((start + (starts[i + 1] ?? duration)) / 2);
    expect(f.phase).toBe(i);
    if (i === 1 || i === 3) {
      expect(f.pylonX).toBe(i === 1 ? -PYLON_X : PYLON_X);
      const radius = Math.hypot(f.x - f.pylonX!, f.z);
      expect(Math.tan(Math.abs(f.roll)) * radius * 1000).toBeCloseTo(f.altitudeFt);
      expect(Math.sign(f.roll)).toBe(i === 1 ? -1 : 1);
    } else {
      expect(f.roll).toBe(0);
      expect(f.pylonX).toBeNull();
    }
  }
});

it("holds the no-wind pivotal altitude and lowers it into a headwind (Denker §16.17.2)", () => {
  const calm = makePattern(0),
    windy = makePattern(15);
  for (let t = 0; t < calm.duration; t += 1) {
    expect(calm.sample(t).groundspeedKt).toBeCloseTo(100);
    expect(calm.sample(t).altitudeFt).toBeCloseTo(885);
  }
  const upwind = windy.sample((windy.starts[1] + windy.starts[2]) / 2);
  expect(upwind.groundspeedKt).toBeCloseTo(85);
  expect(upwind.altitudeFt).toBeCloseTo(885 * 0.85);
  expect(windy.sample(windy.starts[1]).altitudeFt).toBeGreaterThan(885);
});
