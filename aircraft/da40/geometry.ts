import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fuselageOpenings } from "@/lib/fuselage-openings";
import { cutCowlInlets } from "@/lib/cowl";
import { COWL_INLETS } from "../cowl-inlets";
import { drawLivery, liveryLabels, tailTexture } from "../liveries";
import { paintAtlas, sidePaintUV } from "@/lib/livery";
/**
 * Airframe geometry for the DA40 XLS model.
 *
 * Axes: x forward, y up, z toward the right wing. Units: metres.
 * Origin and station mapping:
 *   x = 3.0 − FS, where FS is the AFM fuselage station (metres aft of the Datum Plane, which lies
 *   2.194 m forward of the root-rib leading edge — AFM 6.4 / 2-13). The spinner tip sits at FS ≈ 0.06
 *   (x ≈ 2.94) and the rudder trailing edge at FS ≈ 8.0 (x ≈ −5.0).
 *   y = 0 on the propeller axis. The airplane sits on its wheels in the ground attitude with the
 *   ground at y = −1.235 (AFM three-view: spinner axis 1.24 m above the ground).
 *
 * Profile and planform were traced from the AFM §1.7 three-view (side view de-skewed by 3.6°,
 * 4.41 mm/px) and checked against the AMM Fig. 2-6 stations (panel FS 1775, jack point FS 2410,
 * remote avionics FS 3832) and side photos of DA40 XLS N877US (s/n 40.877) and VH-DIV.
 * Overall: span 11.94 m, length 8.01 m, height 1.97 m, track 2.97 m, propeller Ø 1.83 m.
 */
import * as THREE from "three";
import { densify, finSurface, fuselage, liftingSurface, loft, roundPoly, type Ring } from "@/lib/geometry";
import { V, clamp, lerp } from "@/lib/math";

export { box, cyl, sph, tubeGeo, loft, af } from "@/lib/geometry";

/** Fuselage station (m aft of the datum) → model x. */
export const fs = (station: number) => 3.0 - station;
export const GROUND_Y = -1.235;
export const COWL_FACE_JOIN = fs(0.525);

/* ---------- fuselage ---------- */

/** Firewall (≈FS 1.35, inference), instrument panel (FS 1.78, AFM 6.5 arm of all panel items), roll bar and baggage frame. */
export const FW = fs(1.35),
  PANEL_X = fs(1.78),
  ROLLBAR_X = fs(2.78),
  BAG_FRAME = fs(4.05);

// FS, halfWidth, top y, bottom y — from the de-skewed AFM side view and top view
const PROFILE: number[][] = [
  [0.46, 0.37, 0.205, -0.2],
  [0.52, 0.405, 0.212, -0.235],
  [0.62, 0.44, 0.218, -0.29],
  [0.75, 0.465, 0.22, -0.36],
  [0.9, 0.485, 0.218, -0.44],
  [1.1, 0.5, 0.212, -0.52],
  [1.3, 0.515, 0.205, -0.565],
  [1.41, 0.522, 0.195, -0.585],
  [1.55, 0.532, 0.27, -0.6],
  [1.67, 0.54, 0.35, -0.612],
  [1.89, 0.553, 0.44, -0.63],
  [2.15, 0.567, 0.515, -0.645],
  [2.42, 0.577, 0.548, -0.655],
  [2.64, 0.58, 0.555, -0.66],
  [2.86, 0.576, 0.535, -0.665],
  [3.1, 0.566, 0.505, -0.67],
  [3.3, 0.55, 0.475, -0.67],
  [3.55, 0.525, 0.42, -0.67],
  [3.74, 0.5, 0.36, -0.665],
  [3.96, 0.465, 0.27, -0.645],
  [4.18, 0.42, 0.18, -0.615],
  [4.4, 0.355, 0.08, -0.59],
  [4.62, 0.29, -0.02, -0.57],
  [4.85, 0.255, -0.085, -0.56],
  [5.07, 0.232, -0.14, -0.55],
  [5.51, 0.18, -0.21, -0.535],
  [5.95, 0.155, -0.24, -0.53],
  [6.39, 0.13, -0.265, -0.53],
  [6.9, 0.112, -0.29, -0.525],
  [7.2, 0.095, -0.31, -0.52],
  [7.4, 0.07, -0.33, -0.515],
  [7.47, 0.025, -0.37, -0.48],
];
const FUS = PROFILE.map(([st, hw, top, bot]) => [fs(st), hw, (top - bot) / 2, (top + bot) / 2]);
// Rounded top, fuller belly, slight tumblehome toward the canopy
export const FUSE = fuselage({ table: FUS, nTop: 2.25, nBot: 2.7, tumble: 0.16 });
export const { fus, topY, botY, onSkin } = FUSE;
export const fRing = FUSE.ring;
export const inFus = FUSE.inside;
export const planeRing = FUSE.plate;
export const sectionSlab = FUSE.slab;

/** Canopy / rear-door split line (side sill). */
export const SILL_Y = -0.06;
/** Rear-door hinge line along the left roof edge, a little below the roof crown. */
export const doorHingeY = (x: number) => Math.min(0.46, topY(x) - 0.04);
/** Front canopy: windshield base (front hinge) to the roll bar. Rear door: roll bar to the baggage frame. */
export const CANOPY = { x0: fs(1.41), x1: ROLLBAR_X, hinge: [fs(1.44), 0.17, 0] as [number, number, number] };
export const DOOR = { x0: fs(2.8), x1: fs(3.78) };

/** Skin UV box (side projection) for the painted texture. */
export const SK = { x0: -4.6, x1: 2.6, y0: -0.75, y1: 0.62, W: 2048, H: 512 };

/** Ring angle on the right side (0 = side, π/2 = top) where the upper skin passes height y. */
const thetaAt = (x: number, y: number) => {
  const { hh, cy } = fus(x);
  const py = (y - cy) / hh;
  if (py >= 0) return FUSE.thetaAt(x, y);
  // lower half: superellipse with nBot
  return -Math.asin(Math.pow(clamp(-py, 0, 1), FUSE.nBot / 2));
};

/** Loft of open ring arcs th0(x)..th1(x) between stations x0 > x1, with side-projected UVs. */
function arcLoft(x0: number, x1: number, th: (x: number) => [number, number], step = 0.05, N = 40, scale = 1) {
  const secs: Ring[] = [];
  const n = Math.max(2, Math.ceil((x0 - x1) / step));
  for (let i = 0; i <= n; i++) {
    const x = lerp(x0, x1, i / n),
      [a, b] = th(x);
    secs.push(fRing(x, scale, N, a, b, false));
  }
  const g = loft(secs, { closed: false, caps: false });
  // Ring arcs run nose to tail: reverse the inward winding before lighting.
  const ix = g.index!;
  for (let i = 0; i < ix.count; i += 3) {
    const b = ix.getX(i + 1);
    ix.setX(i + 1, ix.getX(i + 2));
    ix.setX(i + 2, b);
  }
  g.computeVertexNormals();
  return sidePaintUV(g, SK);
}

const PI = Math.PI;
const sill = (x: number) => thetaAt(x, SILL_Y);
const hingeTh = (x: number) => thetaAt(x, doorHingeY(x));

export const OIL_ACCESS = { x: fs(1.17), z: -0.16, radius: 0.071 };

/** Fixed fuselage skin: nose, cabin lower half, rear cabin minus the left rear door, tailcone. */
export function fuselageGeos() {
  const nose = cutCowlInlets(arcLoft(COWL_FACE_JOIN, CANOPY.x0, () => [0, 2 * PI]).rotateZ(-PI / 2), [
    {
      y: -OIL_ACCESS.x,
      z: OIL_ACCESS.z,
      width: OIL_ACCESS.radius / 0.45,
      height: OIL_ACCESS.radius / 0.45,
      exponent: 2,
      minX: 0.08,
    },
  ]).rotateZ(PI / 2);
  const lower = arcLoft(CANOPY.x0, CANOPY.x1, (x) => [PI - sill(x), 2 * PI + sill(x)]);
  // between the roll bar and the door front post the skin is closed
  const post = arcLoft(CANOPY.x1, DOOR.x0, () => [0, 2 * PI]);
  const rearLower = arcLoft(DOOR.x0, DOOR.x1, (x) => [PI - sill(x), 2 * PI + sill(x)]);
  const rearRoof = arcLoft(DOOR.x0, DOOR.x1, (x) => [PI / 2, PI - hingeTh(x)], 0.04, 12);
  const rightFrame = rearFrameGeo(1);
  const tail = arcLoft(DOOR.x1, FUSE.xTail, () => [0, 2 * PI]);
  // The finely curved frame and the coarser tail ring meet at DOOR.x1. A lap strip just under the skin closes the slivers
  // of daylight between their chords, as the bonded joint does.
  const lap = arcLoft(DOOR.x1 + 0.045, DOOR.x1 - 0.02, () => [PI / 2 - 0.75, PI / 2 + 0.75], 0.02, 60, 0.994);
  return [nose, lower, post, rearLower, rearRoof, rightFrame, lap, tail];
}

/* ---------- wing: Wortmann FX 63-137, 5° dihedral, ~1° LE sweep (AFM 1.4) ---------- */
/** Stub-wing joint (root rib, FS 2.194), end of the straight outer panel, wing tip. */
export const WR = 0.35,
  WJ = 1.1,
  WOUT = 5.56,
  WTIP = 5.97;
const LE_STUB = 2.1,
  ROOT_LE = 2.194;
/** Leading-edge station (FS) and chord (m) along the span. */
function leFS(z: number) {
  const a = Math.abs(z);
  if (a <= 0.58) return LE_STUB;
  if (a <= WJ) return lerp(LE_STUB, ROOT_LE, (a - 0.58) / (WJ - 0.58));
  const base = ROOT_LE + (a - WJ) * 0.0175;
  return a <= 5.67 ? base : base + ((a - 5.67) / 0.3) * 0.55; // raked tip
}
function teFS(z: number) {
  const a = Math.abs(z);
  if (a <= 0.58) return LE_STUB + 1.48;
  if (a <= WJ) return lerp(LE_STUB + 1.48, ROOT_LE + 1.26, (a - 0.58) / (WJ - 0.58));
  return ROOT_LE + 1.26 - (a - WJ) * 0.0632;
}
export const wLE = (z: number) => fs(leFS(Math.min(Math.abs(z), WTIP)));
export const wC = (z: number) => Math.max(0.12, teFS(Math.min(Math.abs(z), WTIP)) - leFS(Math.min(Math.abs(z), WTIP)));
/** Chord-line height: 5° dihedral from the root, tips turned up. */
export const wY = (z: number) => {
  const a = Math.abs(z);
  return -0.55 + (a - WR) * 0.0875 + (a > WOUT ? Math.pow(a - WOUT, 1.5) * 0.34 : 0);
};
export const wT = (z: number) => 0.137 - ((Math.abs(z) - WR) / (WTIP - WR)) * 0.012;
const WING = liftingSurface({ le: wLE, chord: wC, y: wY, t: wT, m: 0.04 });
/** Point on the wing at span z and chord fraction xc; up = +1 upper, −1 lower, 0 mean line. */
export const wingP = WING.p;
export const wingSec = WING.sec;
/** Flap and aileron spans (top view): flap z 1.20–3.92, aileron 3.92–5.53; hinge at 78 % chord. */
export const FLAP = { z0: 1.2, z1: 3.9, hinge: 0.78 },
  AIL = { z0: 3.94, z1: 5.53, hinge: 0.8 };
/** Fixed skin must reach the actual hinge: using the flap cut outboard left a 2%-chord hole ahead of each aileron. */
export const wingCut = (z: number) =>
  lerp(FLAP.hinge, AIL.hinge, clamp((Math.abs(z) - FLAP.z1) / (AIL.z0 - FLAP.z1), 0, 1));

/* ---------- T-tail horizontal stabilizer (span ≈ 3.25 m, AFM area 2.34 m²) ---------- */
export const SSPAN = 1.625,
  SY = 0.7;
/** AFM §1.7 plan view: swept LE with a chamfer at the horn tip; straight TE at FS 8.05. */
const tailTipCut = (z: number) => 0.39 * Math.pow(clamp((Math.abs(z) - (SSPAN - 0.08)) / 0.08, 0, 1), 2);
export const sLE = (z: number) => fs(7.15 + (Math.abs(z) / SSPAN) * 0.35) - tailTipCut(z);
export const sC = (z: number) => 0.9 - (Math.abs(z) / SSPAN) * 0.35 - tailTipCut(z);
/** Elevator hinge line FS 7.83 (elevator ≈ 0.665 m², AFM 1.4); horn balance outboard of HZ reaching forward to HF chord. */
export const ELEV_HINGE_X = fs(7.83);
export const EF = (z: number) => clamp((sLE(z) - ELEV_HINGE_X) / sC(z), 0.3, 0.9);
export const HZ = 1.47,
  HF = 0.18;
export const stab = liftingSurface({ le: sLE, chord: sC, y: () => SY, t: () => 0.085, m: 0 });
export const stabSec = stab.sec;

/* ---------- fin and rudder (rudder area ≈ 0.47 m²) ---------- */
// [height y, leading-edge FS, trailing-edge FS] — dorsal fillet from FS 6.28, straight LE swept ≈ 28°
const FIN_FS = [
  [-0.53, 7.3, 7.97],
  [-0.45, 7.05, 7.98],
  [-0.3, 6.28, 7.985],
  [-0.2, 6.5, 7.988],
  [-0.1, 6.66, 7.99],
  [0.0, 6.76, 7.992],
  [0.1, 6.83, 7.994],
  [0.3, 6.938, 7.996],
  [0.5, 7.046, 7.998],
  [0.665, 7.135, 8.0],
];
export const FIN = FIN_FS.map(([h, a, b]) => [h, fs(a), fs(b)]);
const finAt = (h: number) => {
  let i = 0;
  while (i < FIN.length - 2 && h > FIN[i + 1][0]) i++;
  const [h0, a0, b0] = FIN[i],
    [h1, a1, b1] = FIN[i + 1],
    t = clamp((h - h0) / (h1 - h0), 0, 1);
  return [lerp(a0, a1, t), lerp(b0, b1, t)];
};
export const fLE = (h: number) => finAt(h)[0];
export const fC = (h: number) => finAt(h)[0] - finAt(h)[1];
export const FIN_TOP = 0.665,
  RUD_BOT = -0.53;
/** Rudder hinge line: FS 7.40 at the bottom to FS 7.70 at the top (swept ≈ 14°, photos). */
export const hingeX = (h: number) => lerp(fs(7.4), fs(7.7), (h - RUD_BOT) / (FIN_TOP - RUD_BOT));
export const finCut = (h: number) => clamp((fLE(h) - hingeX(h)) / fC(h), 0.02, 0.98);
export const finSec = finSurface({ le: fLE, chord: fC, t: (h) => Math.min(0.12, 0.085 / Math.max(fC(h), 0.3)) }).sec;
export const finHs = [-0.3, -0.25, -0.2, -0.1, 0, 0.1, 0.3, 0.5, 0.6, FIN_TOP];
export const rudHs = [RUD_BOT, -0.49, -0.45, -0.38, -0.3, -0.2, -0.1, 0, 0.1, 0.3, 0.5, 0.6, FIN_TOP];

/* ---------- windows & painted skin ---------- */
export const WIN = {
  /** Rear side window (in the left rear door; fixed on the right). */
  rear: roundPoly(
    [
      [fs(2.85), -0.016],
      [fs(2.87), 0.32],
      [fs(2.93), 0.415],
      [fs(3.05), 0.425],
      [fs(3.36), 0.365],
      [fs(3.6), 0.282],
      [fs(3.72), 0.202],
      [fs(3.74), 0.156],
      [fs(3.67), 0.085],
      [fs(3.51), 0.036],
      [fs(3.16), -0.012],
      [fs(2.92), -0.025],
    ],
    0.22,
    2,
  ),
  /** Opening emergency / vent window in the left side of the canopy (AFM 7.8). */
  vent: roundPoly(
    [
      [fs(1.96), 0.015],
      [fs(1.96), 0.158],
      [fs(2.19), 0.158],
      [fs(2.19), 0.015],
    ],
    0.2,
    2,
  ),
};

// The N949KC windshield wraps across the nose of the canopy. A painted roof fairing
// widens aft between the two side lights. Both halves meet at q=1 (the roof crown).
const cabinSkin = fuselageOpenings(FUSE);
const crown = (x: number) => new THREE.Vector2(x, 1);
const skinAt = (x: number, y: number) => cabinSkin.parameter(onSkin(x, y, 1, 1));
const glassEdge = () => {
  const front = fs(1.46),
    roof = fs(2.13);
  return [
    crown(front),
    ...densify(
      [
        [fs(1.47), topY(fs(1.47)) - 0.009],
        [fs(1.54), 0.14],
        [fs(1.64), 0.062],
        [fs(1.76), 0.005],
        [fs(1.88), -0.018],
        [fs(2.16), -0.022],
        [fs(2.43), -0.015],
        [fs(2.57), 0.005],
        [fs(2.64), 0.044],
        [fs(2.69), 0.13],
        [fs(2.72), 0.31],
        [fs(2.7), 0.38],
        [fs(2.65), 0.409],
        [fs(2.43), 0.427],
        [fs(2.29), 0.452],
        [fs(2.18), 0.485],
      ],
      0.045,
      false,
    ).map(([x, y]) => skinAt(x, y)),
    crown(roof),
  ];
};

function cabinEdge(from: number, to: number, height = (_x: number) => SILL_Y) {
  const steps = Math.ceil(Math.abs(to - from) / 0.04);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = lerp(from, to, i / steps);
    return skinAt(x, height(x));
  });
}

// Build matching apertures and panes from the same curves in unwrapped skin coordinates.
export const canopyGeo = () => {
  const frame = [...glassEdge(), crown(CANOPY.x1), ...cabinEdge(CANOPY.x1, CANOPY.x0), crown(CANOPY.x0)];
  const halves = [-1, 1].map((side) => cabinSkin.patch(frame, [], side));
  return sidePaintUV(joinSkin(halves), SK);
};
export const canopyGlassGeo = () =>
  joinSkin([-1, 1].map((side) => cabinSkin.patch(glassEdge(), side < 0 ? [cabinSkin.outline(WIN.vent)] : [], side)));
export const ventGlassGeo = () => cabinSkin.patch(cabinSkin.outline(WIN.vent), [], -1);
const rearFrameGeo = (side: number) => {
  const upper = side > 0 ? [crown(DOOR.x0), crown(DOOR.x1)] : cabinEdge(DOOR.x0, DOOR.x1, doorHingeY);
  return sidePaintUV(
    cabinSkin.patch([...upper, ...cabinEdge(DOOR.x1, DOOR.x0)], [cabinSkin.outline(WIN.rear)], side),
    SK,
  );
};
export const doorGeo = () => rearFrameGeo(-1);
export const rearGlassGeo = (side: number) => cabinSkin.patch(cabinSkin.outline(WIN.rear), [], side);

/** Static outlines on the fixed skin: right rear window and the cowling / firewall seam. */
export function windowOutlines(): THREE.Vector3[][] {
  const loops: THREE.Vector3[][] = [densify(WIN.rear).map(([x, y]) => onSkin(x, y, 1))];
  loops.push(fRing(FW + 0.04, 1.004, 48));
  return loops;
}
/** Outlines that ride on the left rear door (world coordinates): its window and the door seam. */
export function doorOutlines(): THREE.Vector3[][] {
  const seam = roundPoly(
    [
      [DOOR.x0 - 0.01, SILL_Y + 0.01],
      [DOOR.x0 - 0.01, doorHingeY(DOOR.x0) - 0.01],
      [(DOOR.x0 + DOOR.x1) / 2, doorHingeY((DOOR.x0 + DOOR.x1) / 2) - 0.01],
      [DOOR.x1 + 0.01, doorHingeY(DOOR.x1) - 0.01],
      [DOOR.x1 + 0.01, SILL_Y + 0.01],
    ],
    0.06,
    1,
  );
  return [densify(WIN.rear).map(([x, y]) => onSkin(x, y, -1)), densify(seam).map(([x, y]) => onSkin(x, y, -1, 1.008))];
}
/** Outlines that ride on the canopy: the left emergency window. */
export const canopyOutlines = (): THREE.Vector3[][] => [densify(WIN.vent).map(([x, y]) => onSkin(x, y, -1, 1.01))];

function joinSkin(pieces: THREE.BufferGeometry[]) {
  const result = mergeGeometries(pieces)!;
  pieces.forEach((piece) => piece.dispose());
  return result;
}
export const fixedFuselageGeo = () => cutCowlInlets(joinSkin(fuselageGeos()), COWL_INLETS.da40);

/** Paints N949KC's fuselage graphics (browser only). */
export function paintSkin(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = SK.W;
  c.height = SK.H;
  const g = c.getContext("2d")!;
  const P = ([x, y]: number[]) => [((x - SK.x0) / (SK.x1 - SK.x0)) * SK.W, (1 - (y - SK.y0) / (SK.y1 - SK.y0)) * SK.H];
  g.fillStyle = "#F4F6F7";
  g.fillRect(0, 0, SK.W, SK.H);
  drawLivery("da40", g, P);
  return paintAtlas(c, P, liveryLabels("da40", "fuselage"));
}

export { V };

export const TAIL_PAINT_BOX = { x0: -4.9, x1: -3.0, y0: -0.6, y1: 0.75 };
export const paintTail = () => tailTexture("da40", TAIL_PAINT_BOX);
