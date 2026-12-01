/**
 * Denker, See How It Flies §16.17.2, constant-airspeed case. World coordinates in thousands of feet:
 * +x east, +z south, wind from the north. Each pylon is a focus of its ellipse. Air velocity is
 * perpendicular to the pylon radius, while ground velocity includes wind. AFH 7-14–7-17 supplies the sequence.
 */
export const AIRSPEED_KT = 100;
export const PYLON_X = 2.4;
const TAS = (AIRSPEED_KT * 1.68781) / 1000;
const ENTRY = Math.PI / 4;
const SINE = Math.sin(ENTRY);
const COSINE = Math.cos(ENTRY);
const TAU = Math.PI * 2;

export const PHASES = ["Entry", "Pylon A", "Crossover", "Pylon B", "Exit"] as const;

export function makePattern(windKt: 0 | 15) {
  const e = windKt / AIRSPEED_KT;
  // The diagonal straight legs are common tangents to both ground tracks.
  const latus = PYLON_X * (COSINE + e);
  const joinRadius = latus / (1 + e * COSINE);
  const joinX = PYLON_X - joinRadius * COSINE;
  const joinZ = joinRadius * SINE;
  const halfLeg = joinZ / (TAS * (COSINE + e));

  // Equal areas in equal times. Advance mean anomaly uniformly so the airplane slows into the wind.
  const root = Math.sqrt(1 - e * e);
  const entryE = Math.atan2(root * SINE, e + COSINE);
  const entryM = entryE - e * Math.sin(entryE);
  const meanRate = (TAS * root ** 3) / latus;
  const turnTime = (TAU - 2 * entryM) / meanRate;
  const middle = halfLeg + turnTime;
  const secondTurn = middle + 2 * halfLeg;
  const exit = secondTurn + turnTime;
  const duration = exit + halfLeg;
  const starts = [0, halfLeg, middle, secondTurn, exit];

  function sample(seconds: number) {
    const t = Math.max(0, Math.min(duration, seconds));
    const phase = starts.findLastIndex((start) => t >= start);
    const turning = phase === 1 || phase === 3;
    const side = phase === 3 ? -1 : 1;
    let headingX = phase === 2 ? SINE : -SINE;
    let headingZ = COSINE;
    let x: number;
    let z: number;
    let radius = joinRadius;
    if (turning) {
      const mean = entryM + (t - starts[phase]) * meanRate;
      let anomaly = mean;
      for (let i = 0; i < 4; i++) anomaly -= (anomaly - e * Math.sin(anomaly) - mean) / (1 - e * Math.cos(anomaly));
      const theta = Math.atan2(root * Math.sin(anomaly), Math.cos(anomaly) - e);
      headingX = -side * Math.sin(theta);
      headingZ = Math.cos(theta);
      radius = latus / (1 + e * headingZ);
      x = side * (-PYLON_X + radius * headingZ);
      z = radius * Math.sin(theta);
    } else {
      const leg = (t - starts[phase]) / halfLeg;
      const fraction = phase === 0 ? leg : leg - 1;
      x = (phase === 2 ? 1 : -1) * joinX * fraction;
      z = joinZ * fraction;
    }

    // Denker eq. 16.8: Va · Vg / g. In still air this reduces to the FAA's GS² / 11.3 estimate (knots, feet).
    const altitudeFt = 0.0885 * AIRSPEED_KT * (AIRSPEED_KT + windKt * headingZ);
    return {
      phase,
      x,
      z,
      altitudeFt,
      groundspeedKt: Math.hypot(AIRSPEED_KT * headingX, AIRSPEED_KT * headingZ + windKt),
      yaw: Math.atan2(-headingX, -headingZ),
      roll: turning ? -side * Math.atan2(altitudeFt / 1000, radius) : 0,
      pylonX: turning ? -side * PYLON_X : null,
    };
  }
  return { starts, duration, sample };
}
export type Pattern = ReturnType<typeof makePattern>;
