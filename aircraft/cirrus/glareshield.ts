/**
 * Panel and glareshield of the G6 cabin, shared by the SR20 and SR22T (POH Fig 7-4 and the N594M cockpit photograph).
 * A thin padded lip arches over both displays and down around the outboard vents. Outlines are visual fits.
 */
import * as THREE from "three";
import { mergeGeos, type fuselage } from "@/lib/geometry";
import { glareshieldGeo, lippedPanelGeo, type GlareshieldSpec } from "@/lib/glareshield";

const G6: Omit<GlareshieldSpec, "fuse"> = {
  lip: [
    [0, 0.244],
    [0.14, 0.241],
    [0.28, 0.232],
    [0.385, 0.214],
    [0.446, 0.18],
    [0.474, 0.13],
    [0.482, 0.07],
    [0.484, 0.01],
  ],
  pad: 0.016,
  aft: 2.19,
  root: 2.3,
  // It meets the windshield's lower edge.
  cover: [
    [2.3, 0.274],
    [2.38, 0.296],
    [2.46, 0.4],
    [2.5, 0.4],
  ],
  crown: 0.25,
  panel: { x: 2.28, depth: 0.04, bottom: -0.18, fill: 0.97 },
};

type Fuse = Pick<ReturnType<typeof fuselage>, "ring">;
export const glareshield = (fuse: Fuse) => glareshieldGeo({ ...G6, fuse });
export const instrumentPanel = (fuse: Fuse) => lippedPanelGeo({ ...G6, fuse });

/** Defrost slot let into the cover, with its supply housing below. */
export function defrostSlot() {
  const n = 12;
  const z = (i: number) => (0.42 * i) / n - 0.21;
  const top = Array.from({ length: n + 1 }, (_, i) => new THREE.Vector2(z(i), -G6.crown * z(i) ** 2 + 0.003));
  const bottom = top.map((p) => new THREE.Vector2(p.x, p.y - 0.008)).reverse();
  const slot = new THREE.ExtrudeGeometry(new THREE.Shape([...top, ...bottom]), { depth: 0.02, bevelEnabled: false });
  slot.rotateY(Math.PI / 2).translate(-0.01, 0, 0);
  return mergeGeos([slot, new THREE.BoxGeometry(0.03, 0.03, 0.1).translate(0, -0.017, 0)]);
}
