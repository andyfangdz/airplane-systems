/** Schematic cable lanes in model coordinates. The POH establishes destinations, not clamp stations. */
import { toVec3, type Vec3 } from "@/lib/math";
import { wingP } from "./geometry";

// Stay below the C-section and its cover, above the belly closeout and inboard of the evaporator.
export const underSpar = (z: number): Vec3[] => [
  [1.12, -0.661, z],
  [1.19, -0.689, z],
  [1.49, -0.689, z],
  [1.58, -0.646, z],
];

// Fraction from the camber line toward the upper (+) or lower (−) skin.
export const wingWire = (z: number, chord: number, height: number) =>
  toVec3(wingP(z, chord).lerp(wingP(z, chord, Math.sign(height)), Math.abs(height)));

// The RH magnetometers and OAT probes are outboard of the wet bay. Keep each channel
// aft of the tank rear web while passing the fuel cells, then turn in behind the instrument panel.
export function probeWire(probe: Vec3, adc: Vec3, chord: number): Vec3[] {
  const lane = 0.26 + (chord - 0.64);
  return [
    probe,
    ...[probe[2] - 0.12, 3.65, 3.32, 3.3, 2.4, 1.55].map((z) => wingWire(z, chord, 0.44)),
    wingWire(1.2, 0.722, 0.35),
    wingWire(0.98, 0.741, -0.46),
    wingWire(0.67, 0.76, -0.48),
    [0.72, -0.596, 0.45],
    ...underSpar(lane - 0.12),
    [1.74, -0.59, lane],
    [2.2, -0.52, lane],
    [2.38, -0.25, lane],
    [2.37, -0.21, adc[2]],
    [2.36, adc[1], adc[2]],
    adc,
  ];
}
