import * as THREE from "three";
import { mergeGeos } from "@/lib/geometry";
import { skinMat } from "@/lib/materials";
import { faceLegend } from "../placards";
import type { Vec3 } from "@/lib/math";
import type { SysId } from "@/lib/systems";
import { magAnim, plugAnim, sparkPhase } from "@/lib/anims";
import { AIR_FILTER, ALTERNATE_AIR } from "../depth-anchors";
import { PANEL_X, box, cyl, fs } from "../geometry";
import { part, sim, fires, glow, leverAnim } from "./catalogue";

/* ---------- propeller: MT MTV-12-B/183-59b, 3 blades, Ø 1.83 m ---------- */
export const PROP: Vec3 = [fs(0.38), 0, 0];
const bladeGeo = () => {
  // scimitar planform: tip swept back, root under the spinner
  const sh = new THREE.Shape();
  sh.moveTo(-0.055, 0.14);
  sh.quadraticCurveTo(-0.12, 0.5, -0.045, 0.915);
  sh.lineTo(0.055, 0.905);
  sh.quadraticCurveTo(0.115, 0.5, 0.06, 0.14);
  sh.lineTo(-0.055, 0.14);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: false });
  g.translate(0, 0, -0.011);
  g.rotateY(Math.PI / 2);
  return g;
};
for (let i = 0; i < 3; i++)
  part(bladeGeo, ["propeller", "engine"], {
    id: "parts.engine.propeller-blade.001",
    instance: [i],
    parent: "blade:" + i,
    color: "#2E3439",
    name: "Propeller blade",
    note: "MT wood-composite blade with a fibre-reinforced coating and stainless-steel leading-edge cladding (AFM 7-24). Ø 1.83 m, pitch 11°–30° at 0.75 R (STC SA06-52). Light blades change RPM faster than metal ones — move the levers slowly (AFM 7-22).",
    ext: true,
    pin: i === 0,
  });

/* ---------- engine: Lycoming IO-360-M1A (180 hp @ 2,700) ---------- */
export const CYLS = [
  { n: 1, x: fs(0.76), s: 1 },
  { n: 2, x: fs(0.83), s: -1 },
  { n: 3, x: fs(1.0), s: 1 },
  { n: 4, x: fs(1.07), s: -1 },
];
part(() => box(0.7, 0.24, 0.3), ["engine"], {
  id: "parts.engine.lycoming-io-360-m1a.002",
  pos: [fs(0.92), -0.02, 0],
  color: "#7C858C",
  name: "Lycoming IO-360-M1A",
  fairing: true,
  note: "Air-cooled, four-cylinder, horizontally opposed, direct drive, fuel injected, underslung exhaust. 5,916 cm³ (361 in³), 180 hp at 2,700 RPM (AFM 7-20). Enclosing case is a schematic cutaway in X-ray so its crank/cam mechanism remains visible.",
  pin: true,
});
part(() => box(0.48, 0.1, 0.26), ["engine"], {
  id: "parts.engine.oil-sump.003",
  pos: [fs(0.9), -0.2, 0],
  color: "#6A737A",
  name: "Oil sump",
  fairing: true,
  note: "Wet sump, 4–8 qt (VFR min 4, IFR min 6). Filler neck and dipstick behind a door in the cowling (AFM 2-5, 2-28). The fuel-pressure and fuel-flow sensors are mounted at the sump (SMM 2-18).",
  pin: true,
});
CYLS.forEach((c) => {
  const parent = "cyl:" + c.n;
  part(() => cyl(0.07, 0.18, "z", 18), ["engine"], {
    instance: [c.n, parent],
    id: "parts.engine.part.004",
    parent,
    color: "#7C858C",
    name: "Cylinder " + c.n,
    fairing: true,
    note:
      (c.s > 0 ? "Right" : "Left") +
      " bank (Lycoming numbering assumed: 1-3 right, 2-4 left). CHT probe in each head, EGT probe in each exhaust header (SMM 2-21).",
  });
  for (let k = -2; k <= 2; k++)
    part(() => cyl(0.085, 0.008, "z", 18), ["engine"], {
      id: "parts.engine.part.005",
      instance: [k, c.n, parent],
      parent,
      pos: [0, 0, k * 0.032],
      color: "#8C959C",
      fairing: true,
    });
  part(() => box(0.16, 0.16, 0.06), ["engine"], {
    instance: [c.n, parent],
    id: "parts.engine.part.006",
    parent,
    pos: [0, 0, c.s * 0.115],
    color: "#6A737A",
    name: "Cylinder head " + c.n,
    fairing: true,
    note: "Two spark plugs, CHT probe; fuel-injection nozzle at the intake port. X-ray ghosts the enclosing head/barrel/fins to expose schematic piston and valve detail.",
  });
  (
    [
      ["u", ["U", 0.055]],
      ["l", ["L", -0.055]],
    ] as const
  ).forEach(([instance1, [pos, dy]]) => {
    const mag = c.s > 0 === (pos === "U") ? "R" : "L";
    part(() => cyl(0.014, 0.05, "x", 10), ["engine"], {
      id: "parts.engine.part.007",
      instance: [instance1, c.n, parent],
      parent,
      pos: [-0.1, dy, c.s * 0.115],
      color: "#DADFE2",
      anim: plugAnim(fires(mag), sparkPhase(`${c.n}${pos}`)),
      name: `Spark plug — cyl ${c.n} ${pos === "U" ? "upper" : "lower"}`,
      note: `Fired by the ${mag === "R" ? "right" : "left"} magneto (AMM 74-00-00 p. 6: left magneto fires upper left/lower right; right fires upper right/lower left).`,
    });
  });
});
part(() => cyl(0.045, 0.12, "x"), ["engine"], {
  id: "parts.engine.right-magneto.008",
  pos: [fs(1.27), 0.07, 0.1],
  color: "#3E4A52",
  anim: magAnim(fires("R")),
  name: "Right magneto",
  note: "Slick magneto at the rear of the engine; the G1000 tach sensor sits in its bleed port (SMM 2-19). SlickSTART boosts spark energy for starting (AFM 7-43).",
  pin: true,
});
part(() => cyl(0.045, 0.12, "x"), ["engine"], {
  id: "parts.engine.left-magneto.009",
  pos: [fs(1.27), 0.07, -0.1],
  color: "#3E4A52",
  anim: magAnim(fires("L")),
  name: "Left magneto",
  note: "Second Slick magneto. Run-up check L–BOTH–R–BOTH: max drop 175 RPM, max difference 50 RPM (AFMS p. 47).",
  pin: true,
});
part(() => box(0.1, 0.09, 0.1), ["engine", "propeller"], {
  id: "parts.engine.propeller-governor.010",
  pos: [fs(0.75), 0.12, 0.06],
  color: "#C0602F",
  name: "Propeller governor",
  note: "Flanged onto the front of the engine (arm 0.747 m). Meters engine oil to the hub to hold the RPM set by the blue lever; if the governor or oil supply fails the blades go to fine pitch (max RPM) (AFM 7-22).",
  pin: true,
});
export const ALTERNATOR: Vec3 = [fs(0.64), -0.18, -0.2];
part(() => cyl(0.065, 0.12, "x"), ["electrical", "engine"], {
  id: "parts.engine.alternator-28-v-70-a.011",
  pos: ALTERNATOR,
  color: "#D9960F",
  anim: glow("#5A5040", "#D9960F", () => sim().E.altFeed, ["electrical", "engine"]),
  name: "Alternator — 28 V, 70 A",
  note: "Front of the engine, V-belt driven (AFM 7-42). Regulated by the VR2000 regulator with over-voltage protection; output through the ALT 70 A breaker to the MAIN bus. Case dimensions and mounting coordinates are approximate.",
  pin: true,
});
/** Representative starter envelope, beside the sump and inside the lower cowl; height/lateral position approximate. */
export const STARTER: Vec3 = [fs(0.64), -0.18, 0.2];
part(() => box(0.12, 0.11, 0.12), ["engine", "electrical"], {
  id: "parts.engine.starter-skytec-149-24ls.012",
  pos: STARTER,
  color: "#4B5860",
  anim: glow("#4B5860", "#E7B416", () => sim().E.starterOn, ["engine", "electrical"]),
  name: "Starter (Skytec 149-24LS)",
  note: "Front of the engine, fed from the relay box through the START relay (~160 A). Max 10 s cranking, then 20 s cooling; after 6 attempts let it cool 30 min (AFMS p. 39). Envelope and mounting coordinates are approximate.",
  pin: true,
});
part(() => box(0.08, 0.08, 0.1), ["engine", "fuel"], {
  id: "parts.engine.engine-driven-fuel-pump.013",
  pos: [fs(1.28), -0.12, -0.12],
  color: "#7E8A93",
  name: "Engine-driven fuel pump",
  note: "Mechanical pump at the rear of the engine — the normal fuel supply; has a bleed line (AFM 7-20, 7-31).",
  pin: true,
});
part(() => cyl(0.05, 0.14, "x"), ["engine", "fuel"], {
  id: "parts.engine.fuel-servo-injection-timing-device.014",
  pos: [fs(1.08), -0.31, 0],
  color: "#7E8A93",
  name: "Fuel servo (injection timing device)",
  note: "The AFM schematic's 'injection timing device with screen': meters fuel with airflow and mixture. The fuel-pressure tap is here (AFM 7-31).",
  pin: true,
});
part(() => box(0.06, 0.05, 0.06), ["engine", "fuel"], {
  id: "parts.engine.fuel-distributor.015",
  pos: [fs(0.92), 0.15, 0],
  color: "#7E8A93",
  name: "Fuel distributor",
  note: "Flow divider on top of the engine: four lines to the cylinders, plus a distributor bleed line (AFM 7-31).",
  pin: true,
});
part(() => box(0.06, 0.04, 0.05), ["engine", "fuel", "avionics"], {
  id: "parts.engine.fuel-flow-transducer-shadin.016",
  pos: [fs(0.98), -0.27, 0.15],
  color: "#2F7FE6",
  name: "Fuel-flow transducer (Shadin)",
  note: "Inline in the fuel hose in a fire sleeve, on a bracket at the oil sump; read by the GEA 71 (SMM 2-19).",
});
part(() => box(0.08, 0.14, 0.1), ["engine"], {
  id: "parts.engine.oil-cooler.017",
  pos: [fs(0.6), -0.06, 0.32],
  color: "#9A6A48",
  name: "Oil cooler",
  note: "Oil cooler attached to brackets on the engine-mounting frame; cold oil bypasses it through the thermostatic valve (AMM 79-00-00 p. 1). Right-side position approximate.",
});
part(() => box(0.09, 0.1, 0.11), ["engine"], {
  id: "parts.engine.induction-air-filter.018",
  pos: AIR_FILTER,
  color: "#C9B98F",
  name: "Induction air filter",
  note: "Paper-type filter at the lower-cowl duct, clamped to its housing at the fuel injector. Housing flexible seal joins the molded bottom-cowling intake (AMM 6.02.01 Rev 7, 71-60-00 pp. 1–2). Position and envelope approximate.",
  pin: true,
});
part(() => box(0.03, 0.08, 0.1), ["engine"], {
  id: "parts.engine.alternate-air-door.019",
  pos: ALTERNATE_AIR,
  color: "#E0B040",
  anim: (m) => {
    m.rotation.x = sim().s.eng.altAir ? Math.PI / 6 : 0;
  },
  name: "Alternate air door",
  note: "Rotary alternate-air sleeve at the fuel injector: Bowden cable aligns six body/flange holes to admit engine-compartment air; o-rings seal each end. Pilot-controlled, not an automatic door (AFM 7-23; AMM 71-60-00 pp. 1–2). Schematic sleeve position.",
});
part(() => cyl(0.06, 0.3, "z"), ["engine", "environment"], {
  id: "parts.engine.tuned-exhaust-power-flow.020",
  pos: [fs(0.95), -0.36, 0.06],
  color: "#8A5A3C",
  name: "Tuned exhaust (Power Flow)",
  note: "Underslung exhaust; the XLS has the Power Flow Systems tuned exhaust (AOPA 2008). Hot — can cause burns (AFM 4A-10).",
  pin: true,
});
// open sleeve on the muffler's own axis (muffler r 0.06), its ends necked onto the muffler wall, over the muffler's
// right-hand end (the side the right-intake duct comes from): z 0.105–0.205 leaves the tailpipe outlet (z ≈ 0.06–0.1)
// uncovered, and r 0.068 keeps it below the fuel-flow transducer
part(
  () => {
    const g = new THREE.LatheGeometry(
      [
        [0.0615, -0.05],
        [0.068, -0.038],
        [0.068, 0.038],
        [0.0615, 0.05],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
      24,
    );
    g.rotateX(Math.PI / 2);
    return g;
  },
  ["environment", "engine"],
  {
    id: "parts.engine.muffler-heat-shroud.021",
    pos: [fs(0.95), -0.36, 0.155],
    color: "#E0522B",
    fairing: true,
    name: "Muffler heat shroud",
    note: "Right-front cowl intake feeds the exhaust heat-exchanger shroud, then the firewall heat valve (AMM 21-00-00 pp. 1–3). Power Flow installation is modelled; exact shroud geometry is illustrative and differs from the standard exhaust drawing.",
  },
);

/* ---------- engine controls ---------- */
const Q = { x: fs(2.0), y: -0.27 };
(
  [
    [
      "throttle",
      [
        "Throttle",
        -0.045,
        "#1B1F23",
        () => sim().s.eng.throttle,
        "Left lever, large black knob. Forward = MAX PWR. At the forward stop extra fuel is supplied for high power. The GFC 700 GA button is on the left side of the knob (AFM 7-21; AFMS p. 57).",
      ] as [string, number, string, () => number, string],
    ],
    [
      "rpm-lever",
      [
        "RPM lever",
        0,
        "#2D63B8",
        () => sim().s.eng.rpmLever,
        "Centre lever, blue handle. Forward = HIGH RPM (fine pitch). Sets the governor; RPM then holds regardless of airspeed and throttle (AFM 7-21).",
      ] as [string, number, string, () => number, string],
    ],
    [
      "mixture-lever",
      [
        "Mixture lever",
        0.045,
        "#C8313B",
        () => sim().s.eng.mix,
        "Right lever, red handle with a lock. Forward = RICH; pull to the rear stop to shut the engine down (AFM 7-22, 7-23).",
      ] as [string, number, string, () => number, string],
    ],
  ] as const
).forEach(([instance2, [name, z, color, val, note]], i) => {
  // each lever is tagged with the systems it works; in the engine view the quadrant carries the one label
  const sys: SysId[] = [["engine"], ["engine", "propeller"], ["engine", "fuel"]][i] as SysId[];
  part(() => box(0.03, 0.04, 0.03), sys, {
    id: "parts.engine.part.022",
    instance: [instance2],
    pos: [Q.x, Q.y, z],
    color,
    anim: leverAnim(Q.x, val),
    name,
    note,
    pin: true,
    pinIn: sys.filter((x) => x !== "engine"),
  });
});
part(() => box(0.14, 0.06, 0.15), ["engine", "cabin"], {
  id: "parts.engine.throttle-quadrant.023",
  pos: [Q.x, Q.y - 0.07, 0],
  color: "#39424A",
  name: "Throttle quadrant",
  note: "Large centre console: throttle (black), RPM (blue) and mixture (red) levers with a friction adjuster — a loose friction is the first check for uncommanded RPM changes (AFM 7-21, 3-13).",
  pin: true,
  pinIn: ["engine"],
});
part(() => box(0.02, 0.012, 0.012), ["autopilot"], {
  id: "parts.engine.ga-button.024",
  pos: [Q.x + 0.0, Q.y + 0.01, -0.063],
  color: "#D9D9D9",
  anim: leverAnim(Q.x, () => sim().s.eng.throttle),
  name: "GA button",
  note: "Go-around switch on the left side of the throttle knob: disconnects the AP and commands GA (wings level, 7° nose up) (AFMS p. 57; CRG 6-16).",
  pin: true,
});
// Folded paddle and its two faces (XLS Intro slide 46). Pivot is transverse under the panel.
const airPivot: Vec3 = [fs(1.86), -0.31, -0.14];
const turnAlternateAir = (m: THREE.Mesh) => {
  m.rotation.z = sim().s.eng.altAir ? -Math.PI / 2 : 0;
};
part(
  () =>
    mergeGeos([
      box(0.003, 0.055, 0.045).translate(-0.012, -0.025, 0),
      box(0.04, 0.003, 0.045).translate(0.006, -0.052, 0),
      cyl(0.005, 0.055, "z"),
    ]),
  ["engine"],
  {
    id: "parts.engine.alternate-air-lever.025",
    name: "ALTERNATE AIR lever",
    pos: airPivot,
    color: "#EBECE6",
    anim: turnAlternateAir,
    pin: true,
    pinIn: [],
    note: "White pivoting paddle under the panel. Pulling it aft exposes ALTERNATE AIR ON (AFM 7-23, XLS Intro slide 46).",
  },
);
for (const [id, lines, face] of [
  [
    "normal",
    ["ALTERNATE AIR"],
    () => new THREE.PlaneGeometry(0.042, 0.012).rotateY(-Math.PI / 2).translate(-0.0138, -0.029, 0),
  ],
  [
    "open",
    ["ALTERNATE AIR", "ON"],
    () =>
      new THREE.PlaneGeometry(0.042, 0.024)
        .rotateY(-Math.PI / 2)
        .rotateZ(Math.PI / 2)
        .translate(0.006, -0.0538, 0),
  ],
] as const) {
  const legend = faceLegend([...lines], "#EBECE6", "#283030");
  part(face, ["engine"], {
    id: "parts.engine.alternate-air-legend",
    instance: [id],
    pos: airPivot,
    anim: turnAlternateAir,
    color: "#EBECE6",
    solidMaterial: () => skinMat(legend),
  });
}
part(() => box(0.03, 0.03, 0.03), ["engine", "electrical"], {
  id: "parts.engine.ignition-key-switch.026",
  pos: [PANEL_X - 0.035, -0.17, -0.01],
  pinIn: ["electrical"],
  color: "#A8B0B6",
  anim: (m) => {
    const k = sim().s.eng.key;
    m.rotation.x = { OFF: -0.9, L: -0.45, R: 0, BOTH: 0.45, START: 0.9 }[k];
  },
  name: "Ignition key switch",
  note: "OFF – L – R – BOTH – START, turning right (AFM 7-20). START engages the starter through the START relay; the red STARTER ENGD warning indicates that the starter operates with the key out of START (AFMS p. 20).",
  pin: true,
});
