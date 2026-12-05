import { useView } from "@/lib/view";
import { PlaneGeometry } from "three";
import { skinMat } from "@/lib/materials";
import { faceLegend } from "../placards";
import type { Vec3 } from "@/lib/math";
import { gearLegGeo, mergeGeos, tireGeo } from "@/lib/geometry";
import { brakeAmount, brakeAnim } from "@/lib/anims";
import { GROUND_Y, box, cyl, fs, tubeGeo } from "../geometry";
import {
  casterFork,
  slipMarks,
  toePlate,
  rudderFootBar,
  towSockets,
  mainFairingPlate,
  springElements,
  springHardware,
  wheelPant,
  wheelRim,
} from "../gear-geometry";
import { PEDALS, PEDAL_STATIONS } from "../rig";
import { part, sim } from "./catalogue";

/* ---------- landing gear (track 2.97 m, AFM 1-7) ---------- */
export const MG = { x: fs(2.73), y: -1.045, z: 1.485, r: 0.19 };
/** Approximate valve location under the console, beside the centreline gascolator. */
const PARK_VALVE: Vec3 = [fs(1.9), -0.58, 0.1];
function wheelInspection(id: "left" | "right" | "nose", pos: Vec3, radius: number, width: number, side: number) {
  const parent = id === "nose" ? "caster" : undefined;
  const name = id === "nose" ? "Nose tire slip marks" : "Main tire slip marks";
  part(() => slipMarks(radius, width, side), ["gear"], {
    id: "parts.gear.witness-paint",
    instance: [id],
    name,
    pos,
    parent,
    color: "#CA4336",
    ext: true,
    note: "Paired paint marks on the rim and tire sidewall, aligned beside the valve stem (AFM 4A-6/9, XLS Intro slide 16).",
  });
  part(() => mergeGeos([cyl(0.0035, 0.016, "z"), cyl(0.0042, 0.006, "z", 6).translate(0, 0, side * 0.009)]), ["gear"], {
    id: "parts.gear.tire-valve",
    instance: [id],
    name: "Tire valve stem",
    parent,
    pos: [pos[0], pos[1] - radius * 0.31, pos[2] + side * (width * 0.26 + 0.007)],
    color: "#9C8560",
    ext: true,
  });
}
const showPant =
  (nose: boolean, side = 0) =>
  (m: import("three").Mesh) => {
    const spot = useView.getState().spot;
    const inspecting =
      spot?.names.includes(nose ? "Nose tire slip marks" : "Main tire slip marks") &&
      (!side || !spot.side || spot.side === side);
    m.visible = !sim().s.gear.pantsOff && !inspecting;
  };
[1, -1].forEach((s) => {
  const top: Vec3 = [fs(2.62), -0.6, s * 0.62],
    mid: Vec3 = [fs(2.66), -0.66, s * 0.92];
  part(() => gearLegGeo([top, mid, [MG.x, MG.y + 0.025, s * (MG.z - 0.086)]], 0.105, 0.037), ["gear"], {
    instance: [s],
    id: "parts.gear.main-gear-leg-spring-steel.001",
    color: "#6E7A84",
    solidColor: "#D3D6D6",
    name: "Main gear leg (spring steel)",
    note: "Sprung steel strut — the only shock absorption on the mains (AFM 7-13). Walk-around: strut, fairing, tyre, brake, brake line and slip marks (AFM 4A-6).",
    ext: true,
    pin: s > 0,
  });
  part(() => tireGeo(MG.r, 0.15), ["gear"], {
    instance: [s],
    id: "parts.gear.main-wheel.002",
    pos: [MG.x, MG.y, s * MG.z],
    color: "#2A2F33",
    name: "Main wheel",
    note: "15 × 6.0-6 tyre (with the thin or tall MLG strut) or 6.00-6. Pressure 2.5 bar / 36 psi (AFM 1-7, 4A-6).",
    ext: true,
    pin: s > 0,
  });
  part(() => wheelRim(MG.r, 0.15), ["gear"], {
    instance: [s],
    id: "parts.gear.main-wheel-rim",
    name: "Main wheel rim",
    pos: [MG.x, MG.y, s * MG.z],
    color: "#A9ADB0",
    ext: true,
  });
  wheelInspection(s > 0 ? "right" : "left", [MG.x, MG.y, s * MG.z], MG.r, 0.15, s);
  part(() => wheelPant(false, s), ["gear"], {
    instance: [s],
    id: "parts.gear.wheel-fairing.003",
    pos: [MG.x, MG.y, s * MG.z],
    fairing: true,
    color: "#F3F5F6",
    name: "Wheel fairing",
    anim: showPant(false, s),
    note: "Removable; without the fairings cruise speed drops by about 5 % (AFM 5-17).",
    ext: true,
    pin: s > 0,
  });
  part(mainFairingPlate, ["gear"], {
    id: "parts.gear.main-fairing-mount",
    instance: [s],
    pos: [MG.x, MG.y, s * (MG.z - 0.116)],
    name: "Wheel fairing mounting plate",
    color: "#899198",
    ext: true,
    note: "Mounting plate at the main axle behind the removable fairing (AMM 32-10-00, Fig. 2).",
  });
  part(() => cyl(0.11, 0.03, "z", 20), ["gear"], {
    instance: [s],
    id: "parts.gear.disc-brake-cleveland-30-239.004",
    pos: [MG.x, MG.y, s * (MG.z - 0.1)],
    color: "#9AA3AA",
    ext: true,
    anim: brakeAnim(() => brakeAmount(sim().s.gear, s > 0 ? "R" : "L")),
    name: "Disc brake (Cleveland 30-239)",
    note: "Hydraulic single-disc brake on each main wheel, operated by the toe pedals (AFM 7-13, 6-23).",
    pin: s > 0,
  });
  part(
    () =>
      tubeGeo(
        [
          PARK_VALVE,
          [fs(1.6), -0.55, s * 0.25],
          [fs(2.3), -0.58, s * 0.3],
          [fs(2.55), -0.56, s * 0.5],
          top,
          mid,
          [MG.x + 0.02, MG.y + 0.07, s * (MG.z - 0.13)],
        ],
        0.008,
      ),
    ["gear"],
    {
      instance: [s],
      id: "parts.gear.part.005",
      name: "Brake line (" + (s > 0 ? "R" : "L") + ")",
      ext: true,
      note: "Parking-brake valve → brake cylinder at the wheel (AFM 7-14 hydraulic schematic).",
    },
  );
});
/** Nose-gear leg: pivot at the bottom of the engine mount (≈ FS 1.36), raked steeply forward to the fork (axle ≈ FS 1.03, wheelbase per AFM 1-7). */
export const NOSE_GEAR: Vec3 = [fs(1.36), -0.5, 0];
export const CASTER_LIMIT_DEG = 30; // Fork stops, AMM 32-20-00 p. 1.
const noseAxle: Vec3 = [-0.17, -0.235, 0];
const noseRadius = 0.178;
export const NOSE_CASTER: Vec3 = [0.5, GROUND_Y + noseRadius - NOSE_GEAR[1] - noseAxle[1], 0];
part(
  () =>
    mergeGeos([
      tubeGeo([[0, 0, 0], [0.1, -0.12, 0], NOSE_CASTER], 0.03),
      cyl(0.037, 0.16, "z"),
      cyl(0.038, 0.052).translate(...NOSE_CASTER),
    ]),
  ["gear"],
  {
    id: "parts.gear.nose-gear-strut.006",
    parent: "noseGear",
    color: "#6E7A84",
    name: "Nose gear strut",
    note: "Free-castering nose wheel sprung by an elastomer package (AFM 7-13). There is no nose-wheel steering: steer with rudder and differential braking.",
    ext: true,
    pin: true,
  },
);
const springCenter: Vec3 = [0.1, -0.038, 0];
part(springElements, ["gear"], {
  id: "parts.gear.elastomer-package.007",
  parent: "noseGear",
  pos: springCenter,
  color: "#2A2F33",
  name: "Elastomer package",
  note: "Stack of elastomer discs that springs the nose gear (AFM 7-13).",
  ext: true,
  pin: true,
});
part(springHardware, ["gear"], {
  id: "parts.gear.elastomer-spacers",
  parent: "noseGear",
  pos: springCenter,
  name: "Elastomer spacers and centre tube",
  color: "#A6ABB0",
  ext: true,
  note: "Spacer plates separate the elastomer elements on their centre tube (AMM 32-20-00, Fig. 2).",
});
part(() => casterFork(noseAxle[0], noseAxle[1]), ["gear"], {
  id: "parts.gear.nose-wheel-fork",
  parent: "caster",
  name: "Nose wheel fork",
  color: "#8C9398",
  ext: true,
});
part(() => wheelRim(noseRadius, 0.12), ["gear"], {
  id: "parts.gear.nose-wheel-rim",
  parent: "caster",
  name: "Nose wheel rim",
  pos: noseAxle,
  color: "#A9ADB0",
  ext: true,
});
part(() => tireGeo(noseRadius, 0.12), ["gear"], {
  id: "parts.gear.nose-wheel.008",
  parent: "caster",
  pos: noseAxle,
  color: "#2A2F33",
  name: "Nose wheel",
  note: "5.00-5 tyre, 2.0 bar / 29 psi (AFM 1-7, 4A-9).",
  ext: true,
  pin: true,
});
wheelInspection("nose", noseAxle, noseRadius, 0.12, -1);
const tirePressure = faceLegend(["TIRE PRESSURE", "29 PSI"], "#DFE2DE", "#272B2C");
part(() => new PlaneGeometry(0.073, 0.031).rotateY(Math.PI).rotateZ(-0.35), ["gear"], {
  id: "parts.gear.nose-strut-pressure-placard",
  name: "Nose tire pressure placard",
  parent: "noseGear",
  pos: [0.32, -0.12 + (NOSE_CASTER[1] + 0.12) * 0.55, -0.0305],
  color: "#DFE2DE",
  solidMaterial: () => skinMat(tirePressure),
  ext: true,
});
part(() => wheelPant(true), ["gear"], {
  id: "parts.gear.nose-wheel-fairing.009",
  parent: "caster",
  pos: noseAxle,
  fairing: true,
  color: "#F3F5F6",
  name: "Nose wheel fairing",
  anim: showPant(true),
  note: "Has the holes for the tow bar. Remove the tow bar before starting the engine (AFM 8-3).",
  ext: true,
});
part(towSockets, ["gear"], {
  id: "parts.gear.nose-fairing-tow-sockets",
  parent: "caster",
  pos: noseAxle,
  name: "Tow-bar sockets",
  anim: showPant(true),
  ext: true,
  fairing: true,
  color: "#81888A",
  note: "The tow bar engages both holes in the nose wheel fairing (AMM 09-10-00, Fig. 1).",
});
part(() => box(0.06, 0.12, 0.03), ["gear", "environment"], {
  id: "parts.gear.parking-brake-lever.010",
  pos: [fs(1.86), -0.36, 0.05],
  color: "#B53A3A",
  anim: (m) => {
    m.rotation.z = sim().s.gear.park ? -0.6 : 0.3;
  },
  name: "PARKING BRAKE lever",
  note: "On the small centre console under the panel. Up = released. To set: pull down until it catches, then pump the toe brakes (AFM 7-13).",
  pin: true,
});
part(() => box(0.06, 0.05, 0.06), ["gear"], {
  id: "parts.gear.parking-brake-valve-cleveland-60-59.011",
  pos: PARK_VALVE,
  color: "#7E8A93",
  name: "Parking brake valve (Cleveland 60-59)",
  note: "Between the master cylinders and the wheel brake cylinders; traps pressure while set (AFM 7-14, 6-23). Location assumed.",
});
PEDAL_STATIONS.forEach(({ id: pedalId, z }, i) => {
  const parent = i % 2 === 0 ? "rig:pedL" : "rig:pedR"; // outer-left and inner-right pedals are the left pedals
  part(rudderFootBar, ["gear", "controls"], {
    id: "parts.gear.rudder-foot-bar",
    instance: [pedalId],
    parent,
    pos: [PEDALS.x, PEDALS.y, z],
    name: "Rudder pedal foot bar",
    chan: ["rudder"],
    color: "#30363B",
  });
  part(() => toePlate(i % 2 ? -1 : 1), ["gear", "controls"], {
    id: "parts.gear.rudder-pedal-toe-brake.012",
    instance: [pedalId],
    chan: ["rudder"],
    parent,
    pos: [PEDALS.x, PEDALS.y, z],
    rot: [0, 0, 0.3],
    color: "#30363B",
    name: "Rudder pedal / toe brake",
    note: "Pedals with toe brakes at both front seats; adjustable fore/aft on the ground only — electrically on the XLS with a rocker switch on the leg-room rear wall (AFM 7-8, 7-9).",
    pin: i === 0,
  });
  part(() => cyl(0.014, 0.1), ["gear"], {
    id: "parts.gear.brake-master-cylinder-cleveland-10-54.013",
    instance: [pedalId],
    parent,
    pos: [PEDALS.x + 0.05, PEDALS.y + 0.01, z],
    color: "#8C959C",
    name: "Brake master cylinder (Cleveland 10-54)",
    note: "Four: each pilot pedal cylinder is plumbed in series with the co-pilot's on the same side; the co-pilot cylinders carry the small reservoirs (AFM 7-14).",
    pin: i === 0,
  });
});
part(() => box(0.05, 0.03, 0.06), ["gear", "cabin"], {
  id: "parts.gear.pedal-adjustment-rocker-breaker.014",
  pos: [fs(1.95), -0.52, -0.3],
  color: "#3F4B54",
  name: "Pedal adjustment rocker + breaker",
  note: "XLS electric pedal adjustment (OAM 40-251): rocker on the leg-room rear wall, its circuit breaker just below. Runaway → pull that breaker (AFM 7-9, 4B-10). Rating and bus not in the documents.",
});
