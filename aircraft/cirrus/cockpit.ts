/** Cockpit controls common to the SR20 and SR22T G6. Shapes follow cabin photographs; dimensions are illustrative. */
import { TorusGeometry } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { box, cyl, mergeGeos } from "@/lib/geometry";

/** Rudder pedal with the toe brake face over an open frame, built around the slide origin (POH 7-25, Fig 7-3). */
export function rudderPedal() {
  return mergeGeos([
    cyl(0.009, 0.09, "z", 12).translate(0, -0.037, 0),
    new RoundedBoxGeometry(0.029, 0.022, 0.091, 1, 0.005).translate(-0.004, -0.014, 0),
    ...[-1, 1].map((s) =>
      box(0.017, 0.086, 0.009)
        .rotateX(-s * 0.16)
        .translate(0, 0.02, s * 0.035),
    ),
    new RoundedBoxGeometry(0.02, 0.044, 0.065, 1, 0.009).translate(0, 0.065, 0),
    new TorusGeometry(0.0155, 0.0024, 6, 18).rotateY(Math.PI / 2).translate(-0.011, 0.065, 0),
    cyl(0.009, 0.008, "x", 16).translate(-0.011, 0.065, 0),
    ...[-1, 0, 1].map((i) => box(0.004, 0.002, 0.078).translate(-0.019, -0.014 + i * 0.005, 0)),
    box(0.017, 0.039, 0.02).translate(0, -0.058, 0),
  ]);
}

export const parkBrakeHandle = () =>
  mergeGeos([
    cyl(0.006, 0.052, "x").translate(0.022, 0, 0),
    new RoundedBoxGeometry(0.018, 0.018, 0.069, 1, 0.007).translate(-0.01, 0, 0),
  ]);

/** Airfoil-shaped flap knob on its short stem. */
export const flapKnob = () =>
  mergeGeos([
    cyl(0.005, 0.024, "x", 12).translate(0.006, 0, 0),
    new RoundedBoxGeometry(0.022, 0.012, 0.047, 2, 0.005).translate(-0.008, 0, 0),
  ]);

/** Recessed black gasper with a rolled surround and an open, adjustable nozzle. It faces aft, or inboard from side s. */
export function airOutlet(inboardFrom?: number) {
  const g = mergeGeos([
    cyl(0.021, 0.014, "z", 24).translate(0, 0, -0.005),
    new TorusGeometry(0.02, 0.0032, 6, 24).translate(0, 0, 0.003),
    new TorusGeometry(0.013, 0.003, 6, 24).translate(0, 0, 0.005),
    new TorusGeometry(0.009, 0.002, 6, 24).rotateX(0.22).translate(0, 0, 0.008),
  ]);
  return g.rotateY(inboardFrom === undefined ? -Math.PI / 2 : inboardFrom < 0 ? 0 : Math.PI);
}

/** Airflow and temperature selectors beside a column of vent buttons, on the climate panel's aft face. */
export const climateKnobs = () =>
  mergeGeos([
    ...[-1, 1].map((s) => cyl(0.013, 0.016, "x", 20).translate(-0.017, s * 0.017, 0.007)),
    ...[-2, -1, 0, 1, 2].map((i) => box(0.004, 0.008, 0.009).translate(-0.012, i * 0.012, -0.015)),
  ]);

function keys(count: number, pitch: number, y: number, width: number, height: number) {
  return Array.from({ length: count }, (_, i) =>
    box(0.004, height, width).translate(-0.008, y, (i - (count - 1) / 2) * pitch),
  );
}
function dial(y: number, z: number, r: number) {
  return mergeGeos([
    cyl(r, 0.006, "x", 16).translate(-0.009, y, z),
    cyl(r * 0.79, 0.008, "x", 16).translate(-0.015, y, z),
  ]);
}
/**
 * Key faces on the three sloping console radios (POH 7-15, Fig 7-4 and the MD302-equipped N594M panel photograph), each
 * around its radio's own position. Small pieces are batched by finish.
 */
export const RADIO_KEYS = {
  keyboard: {
    color: "#555B62",
    geo: () =>
      mergeGeos([
        ...[-0.033, -0.023, -0.013, -0.003].flatMap((y) => keys(12, 0.0114, y, 0.009, 0.0075)),
        ...[0.012, 0.022, 0.032].flatMap((y) => keys(5, 0.016, y, 0.013, 0.007)),
        ...[-1, 1].flatMap((s) => [dial(0.026, s * 0.056, 0.01), dial(0.01, s * 0.055, 0.005)]),
      ]),
  },
  numbers: {
    color: "#355890",
    geo: () =>
      mergeGeos(
        Array.from({ length: 10 }, (_, i) => cyl(0.0039, 0.004, "x", 10).translate(-0.008, 0.004, (i - 4.5) * 0.0137)),
      ),
  },
  autopilot: {
    color: "#555B62",
    geo: () =>
      mergeGeos([
        ...[-0.011, 0, 0.011].flatMap((y) => keys(5, 0.016, y, 0.0125, 0.008)),
        dial(0.005, 0.057, 0.01),
        dial(0.005, -0.057, 0.01),
        ...[-1, 1].map((s) => box(0.004, 0.007, 0.019).translate(-0.008, -0.011, s * 0.057)),
      ]),
  },
  audio: {
    color: "#4B5058",
    geo: () =>
      mergeGeos([
        ...keys(9, 0.015, 0.014, 0.012, 0.006),
        ...[0.003, -0.009].flatMap((y) => keys(7, 0.013, y, 0.01, 0.008)),
        ...[-1, 1].map((s) => dial(-0.004, s * 0.061, 0.009)),
      ]),
  },
};
