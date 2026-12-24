import { Shape, ShapeGeometry, ShapeUtils, Vector2 } from "three";
import { loft, mergeGeos, type Ring } from "@/lib/geometry";
import { V } from "@/lib/math";
import { glareshieldGeo, lippedPanelGeo, type GlareshieldSpec } from "@/lib/glareshield";
import { FUSE, PANEL_X, fs, onSkin } from "./geometry";

// Cross-sections of the upholstered face. The dips at the inset panel seams and
// the raised outer rolls follow the N949KC seat covers. Units are metres.
const cushionFace = [
  [-1, -0.011],
  [-0.98, 0.005],
  [-0.88, 0.022],
  [-0.78, 0.025],
  [-0.64, 0.005],
  [-0.6, 0],
  [-0.56, 0.004],
  [-0.32, 0.009],
  [0, 0.01],
  [0.32, 0.009],
  [0.56, 0.004],
  [0.6, 0],
  [0.64, 0.005],
  [0.78, 0.025],
  [0.88, 0.022],
  [0.98, 0.005],
  [1, -0.011],
];

export function seatPan(front: boolean) {
  // The aft cushions meet at the centre of the bench. The front pair leave room for the quadrant.
  const width = front ? 0.178 : 0.224;
  return loft(
    [
      [0.238, 0.83, 0.017],
      [0.224, 0.94, 0.044],
      [0.182, 0.99, 0.049],
      [0.1, 1, 0.033],
      [-0.045, 1, 0.017],
      [-0.14, 1, 0.014],
      [-0.23, 0.9, 0.03],
    ].map(([x, taper, y]) => {
      const half = width * taper;
      return [
        ...cushionFace.map(([z, rise]) => V(x, y + rise, half * z)),
        V(x, -0.026, half * 0.98),
        V(x, -0.045, half * 0.89),
        V(x, -0.045, -half * 0.89),
        V(x, -0.026, -half * 0.98),
      ];
    }),
  );
}

export function seatBack(front: boolean) {
  // Continuous high back with a narrow crown over the shoulders. Front and rear
  // seats follow the cabin roof at their respective AFM stations.
  const height = front ? 0.77 : 0.66;
  return loft(
    [
      [0, 0.179, 0.024],
      [0.05, 0.2, 0.034],
      [0.2, 0.212, 0.054],
      [0.28, 0.215, 0.047],
      [0.29, 0.214, 0.039],
      [0.31, 0.213, 0.046],
      [0.58, 0.186, 0.038],
      [0.68, 0.158, 0.038],
      [0.72, 0.146, 0.031],
      [0.74, 0.14, 0.037],
      [0.9, 0.127, 0.04],
      [0.97, 0.123, 0.037],
      [1, 0.103, 0.021],
    ].map(([t, half, depth]) => {
      const y = height * t;
      const x = -0.24 * y;
      return [
        ...cushionFace.map(([z, rise]) => V(x + depth + rise, y, z * half)),
        V(x - 0.019, y, half * 0.94),
        V(x - 0.034, y, half * 0.72),
        V(x - 0.034, y, -half * 0.72),
        V(x - 0.019, y, -half * 0.94),
      ];
    }),
  );
}

/** These thin, curved trim sections are concave. Triangulate each end within
 * its outline so the end faces don't bridge the open space under the trim. */
function trimLoft(sections: Ring[]) {
  if (ShapeUtils.isClockWise(sections[0].map((p) => new Vector2(p.y, p.z)))) {
    sections.forEach((ring) => ring.reverse());
  }
  const body = loft(sections, { caps: false });
  const end = (ring: Ring, direction: number) => {
    const shape = new Shape(ring.map((p) => new Vector2(-direction * p.z, p.y)));
    return new ShapeGeometry(shape).rotateY((direction * Math.PI) / 2).translate(ring[0].x, 0, 0);
  };
  return mergeGeos([body, end(sections[0], 1), end(sections.at(-1)!, -1)]);
}

/**
 * The padded hood arches over the panel and down both ends, and the panel fills it (XLS panel photos, SMM Fig. 2-1).
 * The cover meets the base of the canopy. Outlines are visual fits.
 */
const HOOD: GlareshieldSpec = {
  fuse: FUSE,
  lip: [
    [0, 0.226],
    [0.13, 0.225],
    [0.25, 0.216],
    [0.35, 0.194],
    [0.43, 0.15],
    [0.472, 0.085],
    [0.498, 0.01],
    [0.51, -0.07],
    [0.514, -0.15],
  ],
  pad: 0.017,
  aft: PANEL_X - 0.085,
  root: PANEL_X + 0.01,
  cover: [
    [PANEL_X + 0.05, 0.255],
    [fs(1.64), 0.258],
    [fs(1.53), 0.222],
    [fs(1.42), 0.17],
  ],
  coverLow: -0.045,
  crown: 0.2,
  panel: { x: PANEL_X - 0.02, depth: 0.04, bottom: -0.26, fill: 0.95 },
};
export const panelHood = () => glareshieldGeo(HOOD);
export const instrumentPanel = () => lippedPanelGeo(HOOD);

/** Lower side trim masks the exterior livery and service runs seen through the canopy. */
export function cabinSidewall(side: number) {
  return trimLoft(
    [1.39, 1.5, 1.62, 1.75, 1.92, 2.17, 2.43, 2.7, 2.8, 3.08, 3.36, 3.58, 3.78, 3.91].map((station) => {
      const x = fs(station);
      return [
        [-0.062, 0.986],
        [-0.069, 0.95],
        [-0.085, 0.936],
        [-0.135, 0.94],
        [-0.215, 0.955],
        [-0.37, 0.947],
        [-0.54, 0.95],
        [-0.56, 0.986],
        [-0.37, 0.993],
        [-0.215, 0.993],
        [-0.135, 0.993],
      ].map(([y, scale]) => onSkin(x, y, side, scale));
    }),
  );
}
