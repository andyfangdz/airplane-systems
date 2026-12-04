/** Qualitative two-blade model, viewed from the pilot's seat. See SOURCES.md. */
export const LOAD_RADIUS = 0.75;
export const SECTION_PITCH_DEG = 16; // Geometric pitch at 75% radius in the 3D propeller.
const RAD = Math.PI / 180;

// Normalize the rotational speed at this station to one. The example has 3° AoA in axial flow.
const airspeed = Math.tan((SECTION_PITCH_DEG - 3) * RAD);

export function bladeSectionFlow(shaftAngleDeg: number, azimuth: number) {
  const angle = shaftAngleDeg * RAD;
  const axial = airspeed * Math.cos(angle);
  const crossflow = airspeed * Math.sin(angle) * Math.cos(azimuth);
  // At three o’clock the blade moves down into the crossflow. At nine o’clock it moves with it.
  const tangential = 1 + crossflow;
  const inflowDeg = Math.atan2(axial, tangential) / RAD;
  return { inflowDeg, attackDeg: SECTION_PITCH_DEG - inflowDeg, relativeSpeed: Math.hypot(axial, tangential) };
}

export function propellerLoading(angleDeg: number, thrustPercent: number) {
  // The in-plane component of the incoming flow changes sign across the disk.
  // The gain exaggerates the difference so the two thrust arrows are easy to compare.
  const bias = 2 * Math.sin(angleDeg * RAD);
  const thrust = thrustPercent / 100;
  return {
    // Azimuth starts at three o'clock and increases clockwise. The opposite blade is π radians ahead.
    bladeThrust: (azimuth: number) => thrust * (1 + bias * Math.cos(azimuth)),
    // Average the moment arm R cos(azimuth) weighted by blade thrust over one turn: mean(cos²) = 1/2.
    offset: thrust > 0 ? (LOAD_RADIUS * bias) / 2 : 0,
    yawMoment: -thrust * LOAD_RADIUS * bias, // left negative, right positive
  };
}
