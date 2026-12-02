/** Sheet-metal structure for the two NAV III Cessnas. Stations come from each model's
 * drawings. Sheet gauges, sections and hole sizes are exaggerated for the cutaway. */
import * as THREE from "three";
import type { Catalogue } from "@/lib/catalogue";
import { cyl, loft, mergeGeos } from "@/lib/geometry";
import { V } from "@/lib/math";
import { FRONT_SPAR, REAR_SPAR, type CessnaAirframe } from "./airframe";

const ALUMINUM = "#94A7AF";
type Station = readonly [member: string, inches: number];

function wingStrip(af: CessnaAirframe, bls: number[], c0: number, c1: number, low: number, high: number) {
  return loft(
    bls.map((bl) => {
      const z = af.Z(bl);
      const at = (chord: number, h: number) => af.wingP(z, chord).lerp(af.wingP(z, chord, Math.sign(h)), Math.abs(h));
      return [at(c0, high), at(c1, high), at(c1, low), at(c0, low)];
    }),
  );
}

/** The carry-through and the detachable wing spars meet at the same section. */
export function spar(af: CessnaAirframe, bls: number[], chord: number) {
  const strip = (c0: number, c1: number, low: number, high: number) => wingStrip(af, bls, c0, c1, low, high);
  return mergeGeos([
    strip(chord - 0.003, chord + 0.003, -0.81, 0.81),
    strip(chord - 0.016, chord + 0.012, 0.81, 0.92),
    strip(chord - 0.016, chord + 0.012, -0.92, -0.81),
  ]);
}

function ellipse(shape: THREE.Shape, x: number, y: number, rx: number, ry: number) {
  const hole = new THREE.Path();
  hole.absellipse(x, y, rx, ry, 0, Math.PI * 2, true, 0);
  shape.holes.push(hole);
}

function sheet(shape: THREE.Shape, depth: number) {
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -depth / 2);
}

function wingRib(af: CessnaAirframe, bl: number, aft: number, tankEnd: boolean) {
  const z = af.Z(bl);
  const profile = new THREE.Shape(af.wingSec(z, 0.012, aft, 0.94).map((p) => new THREE.Vector2(p.x, p.y)));
  // The tank end closes the section between the spars. Intermediate ribs have
  // passages, and the nose rib retains its lightening hole on either side of the bay.
  for (const c of tankEnd ? [0.13] : [0.13, 0.34, 0.47, 0.59]) {
    const center = af.wingP(z, c);
    const r = (af.wingP(z, c, 1).y - center.y) * 0.55;
    ellipse(profile, center.x, center.y, r * 1.15, r);
  }
  return sheet(profile, 0.009).translate(0, 0, z);
}

/** Work in the bulkhead plane. After rotation local -x is increasing butt line. */
function tailFrame(af: CessnaAirframe, fs: number) {
  const x = af.X(fs);
  const contour = (scale: number) => af.fRing(x, scale, 40).map((p) => new THREE.Vector2(-p.z, p.y));
  const profile = new THREE.Shape(contour(0.966));
  profile.holes.push(new THREE.Path(contour(0.82).reverse()));
  return sheet(profile, 0.022)
    .rotateY(Math.PI / 2)
    .translate(x, 0, 0);
}

function floorBulkhead(af: CessnaAirframe, fs: number, height: number) {
  const x = af.X(fs);
  const top = af.Y(height);
  const half = af.onSkin(x, top, 1, 0.985).z;
  const bottom = Array.from({ length: 33 }, (_, i) => {
    const z = half * (i / 16 - 1);
    return new THREE.Vector2(z, af.FUSE.lowerSkinY(x, z) + 0.008);
  });
  const profile = new THREE.Shape([new THREE.Vector2(-half, top), new THREE.Vector2(half, top), ...bottom.reverse()]);
  for (const fraction of [-0.68, -0.34, 0, 0.34, 0.68]) {
    const z = half * fraction;
    const low = af.FUSE.lowerSkinY(x, z) + 0.008;
    ellipse(profile, z, (top + low) / 2, half * 0.1, (top - low) * 0.3);
  }
  return sheet(profile, 0.028)
    .rotateY(Math.PI / 2)
    .translate(x, 0, 0);
}

interface StructureLayout {
  ribs: readonly Station[];
  tank: readonly [number, number];
  attachBL: number;
  flapChord: number;
  aileronChord: number;
  tailStart: number;
  frames: readonly Station[];
  /** Fuselage station and height at the strut/gear fittings under the floor. */
  strutPost: readonly [number, number];
  gearPost: readonly [number, number];
  /** Butt line and lower/upper heights of the welded mount's firewall feet. */
  mount: readonly [number, number, number];
  reference: string;
}

export function registerInternalStructure(cat: Catalogue, af: CessnaAirframe, layout: StructureLayout) {
  const { part } = cat;
  const { ribs, tank, frames, strutPost, gearPost, mount, reference } = layout;
  for (const [key, post, name, load] of [
    ["strut", strutPost, "Forward door-post bulkhead", "the wing strut fittings"],
    ["gear", gearPost, "Main gear bulkhead", "the main gear forgings"],
  ] as const) {
    part(() => floorBulkhead(af, ...post), ["airframe"], {
      id: "parts.structure.floor-bulkhead",
      instance: [key],
      name,
      color: "#718999",
      pin: true,
      note: `The transverse bulkhead ties ${load} into the lower fuselage at the door posts (POH 7-5). Web and openings are schematic.`,
    });
  }
  for (const [key, fs] of frames) {
    part(() => tailFrame(af, fs), ["airframe"], {
      id: "parts.structure.tailcone-bulkhead",
      instance: [key],
      name: "Tailcone bulkhead",
      color: ALUMINUM,
      pin: key === "middle",
      note: `Formed transverse frame at FS ${fs} supports the tailcone skin and leaves the center open for control runs. Section schematic. ${reference}`,
    });
  }

  for (const side of [-1, 1]) {
    for (const [key, chord] of [
      ["front", FRONT_SPAR],
      ["rear", REAR_SPAR],
    ] as const) {
      const ws = side * layout.attachBL;
      part(
        () => {
          // The tang and the cheeks straddle the joint between the cabin and wing webs.
          const spans = [ws - 1.8, ws + 1.8];
          return mergeGeos([
            wingStrip(af, spans, chord - 0.014, chord - 0.004, -0.52, 0.52),
            wingStrip(af, spans, chord + 0.004, chord + 0.014, -0.52, 0.52),
          ]);
        },
        ["airframe"],
        {
          id: "parts.structure.wing-root-fitting",
          instance: [side, key],
          name: "Wing root fitting",
          color: "#8899A4",
          note: "The wing spar bolts to its carry-through at the cabin roof (POH 7-5, MM 57-10-00 Fig. 201). Fitting shape schematic.",
        },
      );
      part(
        () =>
          mergeGeos([
            cyl(0.01, 0.067, "x", 12),
            cyl(0.018, 0.009, "x", 6).translate(0.03, 0, 0),
            cyl(0.016, 0.012, "x", 6).translate(-0.029, 0, 0),
          ]),
        ["airframe"],
        {
          id: "parts.structure.wing-attach-bolt",
          instance: [side, key],
          name: "Wing attach bolt",
          pos: af.P(af.wingP(af.Z(ws), chord)),
          color: "#BCA070",
          note: "Fore-and-aft bolt at the wing-to-fuselage joint (MM 57-10-00 Fig. 201). Hardware dimensions schematic.",
        },
      );
    }

    for (const [key, upper] of [
      ["lower", false],
      ["upper", true],
    ] as const) {
      const height = upper ? mount[2] : mount[1];
      part(
        () => {
          const front = V(...af.P3(0, side * mount[0], height));
          const rear = af.skin(strutPost[0], upper ? height : strutPost[1], side, 0.955);
          return loft(
            [front, rear].map((p) =>
              [
                [-1, -1],
                [-1, 1],
                [1, 1],
                [1, -1],
              ].map(([y, z]) => V(p.x, p.y + y * 0.014, p.z + z * 0.012)),
            ),
          );
        },
        ["airframe"],
        {
          id: "parts.structure.engine-mount-stringer",
          instance: [side, key],
          name: "Engine mount stringer",
          note: "One of four stringers that carry engine loads from the firewall back to the forward door posts (POH 7-5). Section and route schematic.",
          color: "#708796",
          pin: side > 0 && upper,
        },
      );
    }

    // Longitudinal strips track the changing tailcone section at each frame.
    for (const [key, angle] of [
      ["upper", 0.6],
      ["lower", -0.6],
    ] as const) {
      part(
        () =>
          loft(
            [layout.tailStart, ...frames.map(([, fs]) => fs)].map((fs) => {
              const x = af.X(fs);
              const a = side > 0 ? angle : Math.PI - angle;
              const edge = (scale: number) => af.fRing(x, scale, 1, a - 0.045, a + 0.045, false);
              return [...edge(0.965), ...edge(0.91).reverse()];
            }),
          ),
        ["airframe"],
        {
          id: "parts.structure.tailcone-stringer",
          instance: [side, key],
          name: "Tailcone stringer",
          color: "#637E8E",
          note: "Longitudinal stringers stiffen the skin between the formed bulkheads (POH 7-5). Representative runs and sections.",
          pin: side < 0 && key === "upper",
        },
      );
    }

    for (const [key, ws] of ribs) {
      const end = ws === tank[0] || ws === tank[1];
      const wet = ws >= tank[0] && ws <= tank[1];
      const aft = (ws <= af.S.wing.kinkBL ? layout.flapChord : layout.aileronChord) - 0.006;
      part(() => wingRib(af, side * ws, aft, end), wet ? ["airframe", "fuel"] : ["airframe"], {
        id: "parts.structure.wing-rib",
        instance: [side, key],
        name: end ? "Fuel bay end rib" : wet ? "Fuel bay intermediate rib" : "Formed wing rib",
        note: `Wing station ${ws}. ${end ? "The rib closes the end of the integral tank between the spars." : wet ? "Openings in the web let fuel pass between bays." : "The formed rib supports the aluminum skin between the leading edge and the control surface."} Rib profile and openings are schematic. ${reference}`,
        color: end ? "#738D98" : ALUMINUM,
        pin: side > 0 && (ws === tank[1] || key === "outer-mid"),
      });
    }
    for (const [key, sign] of [
      ["upper", 1],
      ["lower", -1],
    ] as const) {
      part(
        () =>
          wingStrip(
            af,
            [ribs[0][1], af.S.wing.kinkBL, 208].map((b) => side * b),
            0.452,
            0.468,
            sign * 0.86,
            sign * 0.93,
          ),
        ["airframe"],
        {
          id: "parts.structure.wing-stringer",
          instance: [side, key],
          name: "Wing skin stringer",
          color: "#617D8B",
          note: "Spanwise stringers stiffen the wing skin between ribs (POH 7-5). Representative upper and lower runs.",
        },
      );
    }
  }
}
