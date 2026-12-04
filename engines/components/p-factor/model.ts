/** Qualitative two-blade model, viewed from the pilot's seat. See SOURCES.md. */
export const LOAD_RADIUS = 0.72;

export function propellerLoading(angleDeg: number, thrustPercent: number) {
  // The in-plane component of the incoming flow changes sign across the disk.
  // The gain exaggerates the difference so the two thrust arrows are easy to compare.
  const bias = 2 * Math.sin((angleDeg * Math.PI) / 180);
  const thrust = thrustPercent / 100;
  return {
    // Azimuth starts at three o'clock and increases clockwise. The opposite blade is π radians ahead.
    bladeThrust: (azimuth: number) => thrust * (1 + bias * Math.cos(azimuth)),
    // Average the moment arm R cos(azimuth) weighted by blade thrust over one turn: mean(cos²) = 1/2.
    offset: thrust > 0 ? (LOAD_RADIUS * bias) / 2 : 0,
    yawMoment: -thrust * LOAD_RADIUS * bias, // left negative, right positive
  };
}
