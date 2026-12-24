import { expect, test } from "vitest";
import {
  LOAD_RADIUS,
  SECTION_PITCH_DEG,
  bladeSectionFlow,
  propellerLoading,
} from "@/engines/components/p-factor/model";

// FAA PHAK, pp. 5-32–5-33, fig. 5-51. Azimuth zero is the descending blade at three o'clock.
test("two opposite blades have equal thrust with the shaft aligned", () => {
  const aligned = propellerLoading(0, 80);
  expect(aligned.bladeThrust(0)).toBe(aligned.bladeThrust(Math.PI));
  expect(aligned.offset).toBe(0);
  expect(aligned.yawMoment).toBeCloseTo(0);
});

test("tilting the shaft up loads the descending blade and shifts mean thrust right", () => {
  const high = propellerLoading(12, 80);
  expect(high.bladeThrust(0)).toBeGreaterThan(high.bladeThrust(Math.PI));
  expect(high.bladeThrust(Math.PI / 2)).toBeCloseTo(high.bladeThrust((3 * Math.PI) / 2));
  expect(high.offset).toBeGreaterThan(0);
  expect(high.yawMoment).toBeLessThan(0);

  let moment = 0,
    total = 0;
  for (let i = 0; i < 360; i++) {
    const azimuth = (i * Math.PI) / 180;
    const thrust = high.bladeThrust(azimuth);
    moment += LOAD_RADIUS * Math.cos(azimuth) * thrust;
    total += thrust;
  }
  expect(moment / total).toBeCloseTo(high.offset);
});

test("negative incidence reverses the yaw, and reducing thrust reduces the moment", () => {
  const high = propellerLoading(12, 80);
  const low = propellerLoading(-12, 80);
  expect(low.bladeThrust(Math.PI)).toBeCloseTo(high.bladeThrust(0));
  expect(low.offset).toBeCloseTo(-high.offset);
  expect(low.yawMoment).toBeCloseTo(-high.yawMoment);
  expect(propellerLoading(12, 40).yawMoment).toBeCloseTo(high.yawMoment / 2);
  const idle = propellerLoading(12, 0);
  expect(idle.bladeThrust(0)).toBe(0);
  expect(idle.yawMoment).toBeCloseTo(0);
});

// FAA PHAK fig. 5-44: section AoA is measured from local relative wind to the chord.
test("at zero shaft incidence both sections retain the example's three degrees of blade AoA", () => {
  const rising = bladeSectionFlow(0, Math.PI);
  expect(rising).toEqual(bladeSectionFlow(0, 0));
  expect(rising.attackDeg).toBeCloseTo(3);
  expect(rising.inflowDeg + rising.attackDeg).toBeCloseTo(SECTION_PITCH_DEG);
});

test("crossflow flattens the descending blade's inflow and reverses sides at negative incidence", () => {
  for (const incidence of [1, 12, 15]) {
    const rising = bladeSectionFlow(incidence, Math.PI);
    const descending = bladeSectionFlow(incidence, 0);
    expect(descending.attackDeg).toBeGreaterThan(rising.attackDeg);
    expect(descending.relativeSpeed).toBeGreaterThan(rising.relativeSpeed);
    expect(bladeSectionFlow(incidence, Math.PI / 2).attackDeg).toBeCloseTo(
      bladeSectionFlow(incidence, -Math.PI / 2).attackDeg,
    );
    expect(descending.inflowDeg).toBeLessThan(rising.inflowDeg);
    expect(descending).toEqual(bladeSectionFlow(-incidence, Math.PI));
    expect(rising).toEqual(bladeSectionFlow(-incidence, 0));
  }
});
