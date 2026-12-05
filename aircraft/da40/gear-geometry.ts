import { ExtrudeGeometry, LatheGeometry, Path, Shape, Vector2 } from "three";
import { cutCowlInlets } from "@/lib/cowl";
import { box, cyl, interp, loft, mergeGeos } from "@/lib/geometry";
import { V } from "@/lib/math";

// Representative N949KC fairing sections, registered to the wheel axle.
// Each row is [x, half-width, bottom, top] in metres. The nose pant has a
// longer tail and a higher lower lip than the main pant.
const mainPant = [
  [0.367, 0.001, 0.005, 0.01],
  [0.344, 0.036, -0.01, 0.038],
  [0.29, 0.071, -0.042, 0.105],
  [0.213, 0.09, -0.083, 0.179],
  [0.098, 0.094, -0.108, 0.21],
  [-0.002, 0.094, -0.106, 0.21],
  [-0.133, 0.094, -0.094, 0.188],
  [-0.248, 0.082, -0.04, 0.152],
  [-0.34, 0.046, 0.021, 0.125],
  [-0.386, 0.015, 0.052, 0.113],
  [-0.402, 0.001, 0.098, 0.107],
];
const nosePant = [
  [0.373, 0.001, 0.03, 0.033],
  [0.348, 0.037, 0.013, 0.066],
  [0.29, 0.074, -0.024, 0.138],
  [0.206, 0.092, -0.063, 0.214],
  [0.081, 0.094, -0.062, 0.235],
  [-0.028, 0.094, -0.06, 0.231],
  [-0.17, 0.092, -0.043, 0.198],
  [-0.296, 0.065, 0.004, 0.145],
  [-0.396, 0.027, 0.045, 0.104],
  [-0.446, 0.015, 0.051, 0.098],
  [-0.462, 0.001, 0.054, 0.095],
];

/** In the side view of the local nose pant the tow sockets sit forward and above the axle. */
export const TOW_SOCKET = { x: 0.155, y: 0.027, radius: 0.018 };

function pantSection(profile: number[][], x: number, nose: boolean) {
  const radius = nose ? 0.178 : 0.19;
  const bottom = interp(profile, 2, x),
    top = interp(profile, 3, x);
  // Open belly around the tyre. Elsewhere the two lips meet on the centreline.
  const slot = Math.sqrt(Math.max(0, 1 - (x / (radius + 0.035)) ** 2));
  // Allow for the study installation's brake disc on the inboard face of the main wheel.
  const width = interp(profile, 1, x) + (nose ? 0.008 : 0.035) * slot;
  const end = Math.PI - Math.asin(slot * (nose ? 0.7 : 0.83));
  return { bottom, top, slot, width, end };
}

export function wheelPant(nose: boolean, side = 1) {
  const profile = nose ? nosePant : mainPant;
  const length = profile[0][0] - profile.at(-1)![0];
  const shell = loft(
    Array.from({ length: 41 }, (_, row) => {
      const x = profile[0][0] - (length * (1 - Math.cos((Math.PI * row) / 40))) / 2;
      const { bottom, top, slot, width, end } = pantSection(profile, x, nose);
      const arc = Array.from({ length: 33 }, (_, i) => {
        const angle = end * (i / 16 - 1);
        const height = (Math.cos(angle) - Math.cos(end)) / (1 - Math.cos(end));
        const lateral = Math.sin(angle);
        // The inboard skirt encloses the brake disc and its axle carrier down to the open lip.
        const brakeClearance = !nose && side * lateral < 0 ? 0.024 * slot * (1 - height) : 0;
        return V(
          x,
          bottom + height ** 0.74 * (top - bottom),
          (width + brakeClearance) * Math.sign(lateral) * Math.abs(lateral) ** 0.72,
        );
      });
      // Turn the edge back into the wheel well to give the composite lip thickness.
      const inner = (p: (typeof arc)[number]) => V(x, p.y + 0.002 * slot, p.z * 0.965);
      return [inner(arc[0]), ...arc, inner(arc.at(-1)!)];
    }),
    { closed: false, caps: false },
  );
  // Clip along the transverse axis. Only the inboard face admits the main spring.
  const rotation = ((nose ? 1 : -side) * Math.PI) / 2;
  shell.rotateY(rotation);
  const aperture = nose
    ? {
        z: -TOW_SOCKET.x,
        y: TOW_SOCKET.y,
        width: TOW_SOCKET.radius / 0.45,
        height: TOW_SOCKET.radius / 0.45,
        exponent: 2,
        minX: -0.2,
      }
    : { z: side * -0.015, y: 0.06, width: 0.151, height: 0.09, exponent: 3, minX: 0.035 };
  const sides = cutCowlInlets(shell, [aperture]).rotateY(-rotation);
  if (!nose) return sides;
  // The nose leg enters through the crown immediately aft of the caster pivot.
  return cutCowlInlets(sides.rotateZ(-Math.PI / 2), [
    { y: -0.146, z: 0, height: 0.165, width: 0.098, exponent: 3, minX: 0.13 },
  ]).rotateZ(Math.PI / 2);
}

/** The recess follows the curved pant instead of floating on a flat side plane. */
export function towSockets() {
  return mergeGeos(
    [-1, 1].map((side) =>
      loft(
        [
          [TOW_SOCKET.radius + 0.003, 0.0004],
          [TOW_SOCKET.radius + 0.0002, 0.0013],
          [TOW_SOCKET.radius - 0.0008, 0],
          [TOW_SOCKET.radius - 0.0008, -0.014],
        ].map(([radius, depth]) =>
          Array.from({ length: 32 }, (_, i) => {
            const a = (side * i * Math.PI) / 16;
            const x = TOW_SOCKET.x + radius * Math.cos(a),
              y = TOW_SOCKET.y + radius * Math.sin(a);
            const { bottom, top, end, width } = pantSection(nosePant, x, true);
            const cosine = Math.cos(end) + ((y - bottom) / (top - bottom)) ** (1 / 0.74) * (1 - Math.cos(end));
            const z = width * (1 - cosine ** 2) ** 0.36;
            return V(x, y, side * (z + depth));
          }),
        ),
        { caps: false },
      ),
    ),
  );
}

/** Fork cheeks, relieved webs and axle hardware on the trailing side of the swivel, AMM 32-20-00 Fig. 1. */
export function casterFork(axleX: number, axleY: number) {
  const x = axleX + TOW_SOCKET.x,
    y = axleY + TOW_SOCKET.y;
  const outline = new Shape();
  outline.moveTo(x + 0.025, y);
  outline.quadraticCurveTo(x + 0.026, y + 0.035, x - 0.007, y + 0.031);
  outline.lineTo(axleX - 0.007, axleY + 0.018);
  outline.quadraticCurveTo(axleX - 0.035, axleY, axleX - 0.004, axleY - 0.019);
  outline.lineTo(x + 0.012, y - 0.028);
  outline.quadraticCurveTo(x + 0.025, y - 0.024, x + 0.025, y);
  const socket = new Path();
  socket.absarc(x, y, TOW_SOCKET.radius - 0.001, 0, 2 * Math.PI, true);
  outline.holes.push(socket);
  const relief = new Path();
  relief.moveTo(x - 0.03, y + 0.013);
  relief.quadraticCurveTo(x - 0.021, y - 0.007, x - 0.035, y - 0.013);
  relief.lineTo(axleX + 0.024, axleY - 0.008);
  relief.quadraticCurveTo(axleX + 0.014, axleY + 0.002, axleX + 0.029, axleY + 0.009);
  relief.closePath();
  const cheek = () =>
    new ExtrudeGeometry(outline, {
      depth: 0.004,
      bevelEnabled: false,
      curveSegments: 12,
    });
  // A thin inner web closes the milled pocket. Both layers admit the tow pin.
  const cheeks = [-1, 1].map((side) => cheek().translate(0, 0, side * 0.069 - 0.002));
  outline.holes.push(relief);
  for (const side of [-1, 1]) {
    cheeks.push(cheek().translate(0, 0, side * 0.073 - 0.002));
    const lug = new Shape();
    lug.moveTo(-0.023, -0.075);
    lug.lineTo(0.008, -0.074);
    lug.lineTo(x + 0.018, y + 0.023);
    lug.lineTo(x - 0.017, y + 0.022);
    lug.closePath();
    cheeks.push(new ExtrudeGeometry(lug, { depth: 0.008, bevelEnabled: false }).translate(0, 0, side * 0.065 - 0.004));
  }
  return mergeGeos([
    ...cheeks,
    cyl(0.018, 0.15, "z").translate(-0.012, -0.076, 0),
    cyl(0.019, 0.089).translate(0, -0.034, 0),
    cyl(0.013, 0.158, "z").translate(axleX, axleY, 0),
    ...[-1, 1].map((side) => cyl(0.016, 0.007, "z", 6).translate(axleX, axleY, side * 0.08)),
  ]);
}

/** Steel carrier behind each main pant, AMM 32-10-00 Fig. 2. */
export function mainFairingPlate() {
  const shape = new Shape();
  shape.moveTo(-0.107, -0.014);
  shape.lineTo(0.107, -0.014);
  shape.lineTo(0.111, -0.009);
  shape.lineTo(0.111, 0.009);
  shape.lineTo(0.107, 0.014);
  shape.lineTo(-0.107, 0.014);
  shape.lineTo(-0.111, 0.009);
  shape.lineTo(-0.111, -0.009);
  shape.closePath();
  for (const x of [-0.099, -0.083, 0.083, 0.099]) {
    const hole = new Path();
    hole.absarc(x, 0, 0.003, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return new ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false, curveSegments: 8 }).rotateZ(0.48);
}

/** Five main elastomer elements on the common tube, AMM 32-20-00 Fig. 2 (Lycoming). */
export function springElements() {
  return mergeGeos(Array.from({ length: 5 }, (_, i) => cyl(0.03, 0.027, "y", 32).translate(0, (i - 2) * 0.032, 0)));
}
export function springHardware() {
  return mergeGeos([
    cyl(0.008, 0.18),
    ...Array.from({ length: 6 }, (_, i) => cyl(0.032, 0.004).translate(0, (i - 2.5) * 0.032, 0)),
    cyl(0.012, 0.008, "y", 6).translate(0, 0.087, 0),
  ]);
}

/** Recessed rim and raised axle boss, sharing the open centre of the tyre. */
export function wheelRim(radius: number, width: number) {
  const profile = [
    [0, -0.44],
    [0.14, -0.44],
    [0.18, -0.27],
    [0.36, -0.25],
    [0.42, -0.41],
    [0.48, -0.41],
    [0.48, 0.41],
    [0.42, 0.41],
    [0.36, 0.25],
    [0.18, 0.27],
    [0.14, 0.44],
    [0, 0.44],
  ];
  return new LatheGeometry(
    profile.map(([r, z]) => new Vector2(r * radius, z * width)),
    32,
  ).rotateX(Math.PI / 2);
}

/** Tire and rim witness paint follows the two different sidewall depths (XLS Intro slide 16). */
export function slipMarks(radius: number, width: number, side: number) {
  const stripe = (rows: number[][], halfWidth: number) =>
    loft(
      rows.map(([r, z]) => [-halfWidth, halfWidth].map((w) => V(side * radius * w, -radius * r, side * z * width))),
      { closed: false, caps: false },
    );
  return mergeGeos([
    stripe(
      [
        [0.41, 0.405],
        [0.43, 0.418],
        [0.474, 0.418],
      ],
      0.021,
    ),
    stripe(
      [
        [0.51, 0.457],
        [0.58, 0.49],
        [0.662, 0.507],
      ],
      0.027,
    ),
  ]);
}

/** Hinged toe plate, separate from the pedal's fixed transverse foot bar. */
export function toePlate(side: number) {
  const shape = new Shape();
  shape.moveTo(-0.038, 0);
  shape.lineTo(-0.004, 0);
  shape.lineTo(0.051, 0.055);
  shape.lineTo(0.05, 0.068);
  shape.lineTo(-0.037, 0.068);
  shape.closePath();
  const plate = new ExtrudeGeometry(shape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.0015,
    bevelSize: 0.0015,
    bevelSegments: 1,
  });
  const topLip = box(0.091, 0.004, 0.012).translate(0.0065, 0.0675, 0.004);
  return mergeGeos([plate, topLip]).rotateY((-side * Math.PI) / 2);
}

export function rudderFootBar() {
  return mergeGeos([cyl(0.011, 0.102, "z"), box(0.014, 0.115, 0.016).translate(0, -0.052, 0)]);
}
