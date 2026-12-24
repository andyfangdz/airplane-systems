// Frozen row keys identify authored members; preserve these tokens when inserting, moving or reshaping a row.
/**
 * C182T catalogue: structure (firewall, aft cabin wall, spars, struts and fittings, door posts, tiedowns, steps) and the
 * cockpit panel, pedestal and seats.
 */
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glareshieldGeo, lippedPanelGeo, type GlareshieldSpec } from "@/lib/glareshield";
import { SEAT_INSERT, SEAT_LEATHER } from "../../cessna/cabin-trim";
import { backInserts, cushionInserts, seatBackrest, seatCushion, type SeatSize } from "@/lib/seats";
import * as THREE from "three";
import { FRONT_SPAR, REAR_SPAR } from "../../cessna/airframe";
import { registerInternalStructure, spar } from "../../cessna/internal-structure";
import { V } from "@/lib/math";
import { mergeGeos } from "@/lib/geometry";
import {
  AF,
  AIL_C,
  FLAP_C,
  TANK_BL,
  X,
  Y,
  Z,
  box,
  cyl,
  onSkin,
  planeRing,
  rearRoofGeo,
  FUSE,
  sph,
  strutGeo,
  tubeGeo,
  wingP,
} from "../geometry";
import { CAT, P3, PV, part } from "./catalogue";
import { RUD_TRIM } from "../rig";

/* ---------- structure ---------- */
const attachBL = 22;
part(() => planeRing(X(0)), ["airframe", "engine"], {
  id: "parts.structure.firewall-fs-0-datum.001",
  plate: true,
  pin: true,
  name: "Firewall — FS 0 (datum)",
  note: "Reference datum: front face of the firewall, lower portion (POH 2-8, 6-5). The J-box (PDM) is on its left forward side.",
});
part(() => planeRing(X(134), 0.97), ["airframe", "cabin"], {
  id: "parts.structure.aft-cabin-wall-fs-134.002",
  solidColor: "#8C8880",
  plate: true,
  pin: true,
  name: "Aft cabin wall — FS 134",
  note: "Aft baggage wall (≈ FS 134), “a convenient interior reference point” (POH 6-14). The ELT is behind this partition; the main battery, GIAs, AHRS and transponder sit in the tailcone (POH 2-21, 6-20).",
});
(
  [
    [
      "row-001",
      FRONT_SPAR,
      "Front carry-through spar",
      "The wings attach to front and rear carry-through spars across the cabin top (POH 7-5).",
    ],
    ["row-002", REAR_SPAR, "Rear carry-through spar", "Rear carry-through spar at the rear door posts (POH 7-5)."],
  ] as [string, number, string, string][]
).forEach(([rowKey1, c, name, note]) =>
  part(() => spar(AF, [-attachBL, 0, attachBL], c), ["airframe"], {
    instance: [rowKey1],
    id: "parts.structure.part.003",
    color: "#3D5A73",
    name,
    note,
    pin: true,
  }),
);
[1, -1].forEach((s) => {
  part(
    () =>
      spar(
        AF,
        [attachBL, AF.S.wing.kinkBL, 208].map((b) => s * b),
        FRONT_SPAR,
      ),
    ["airframe"],
    {
      instance: [s],
      id: "parts.structure.wing-front-spar.004",
      color: "#3D5A73",
      name: "Wing front spar",
      note: "Full-span front spar with the wing-to-fuselage and wing-to-strut attach fittings (POH 7-5).",
      pin: s > 0,
    },
  );
  part(
    () =>
      spar(
        AF,
        [attachBL, AF.S.wing.kinkBL, 136].map((b) => s * b),
        REAR_SPAR,
      ),
    ["airframe"],
    {
      instance: [s],
      id: "parts.structure.wing-rear-spar-partial-span.005",
      color: "#3D5A73",
      name: "Wing rear spar (partial span)",
      note: "The aft spars are partial-span spars with wing-to-fuselage attach fittings (POH 7-5).",
      pin: s > 0,
    },
  );
  // lift strut: base of the forward door post → front spar near the chord break (Fig 1-1)
  const lo = PV(onSkin(X(29.5), Y(28.5), s, 1.0)),
    hi = PV(wingP(s * Z(100), FRONT_SPAR, -1).add(V(0, -0.02, 0)));
  part(() => strutGeo(lo, hi, 0.16, 0.055), ["airframe"], {
    instance: [s],
    id: "parts.structure.wing-strut.006",
    color: "#E9EDF0",
    name: "Wing strut",
    note: "One streamlined lift strut per side from the fitting at the base of the forward door post to the front spar near the chord break (POH 7-5, Fig 1-1). Use the struts as push points when moving the airplane by hand (POH 7-19).",
    ext: true,
    pin: s > 0,
  });
  (
    [
      ["row-001", lo],
      ["row-002", hi],
    ] as const
  ).forEach(([rowKey2, p], i) =>
    part(() => sph(0.03), ["airframe"], {
      id: "parts.structure.part.007",
      instance: [s, rowKey2],
      pos: p,
      color: "#E0522B",
      name: i ? "Strut-to-wing fitting" : "Strut-to-fuselage fitting",
      note: i
        ? "On the wing front spar."
        : "Bulkhead with attach fittings at the base of the forward door post (POH 7-5).",
      ext: true,
      pin: s > 0,
    }),
  );
  part(
    () => tubeGeo([PV(onSkin(X(29.8), Y(29), s, 0.955)), PV(onSkin(X(30.6), Y(76), s, 0.955))], 0.012),
    ["airframe", "cabin"],
    {
      instance: [s],
      id: "parts.structure.forward-door-post.008",
      color: "#5C6E7E",
      name: "Forward door post",
      note: "Strut attach fitting at its base; the aileron cables run up inside it (POH 7-5, Fig 7-1).",
    },
  );
  part(
    () => tubeGeo([PV(onSkin(X(65.3), Y(28), s, 0.955)), PV(onSkin(X(65.3), Y(76.5), s, 0.955))], 0.012),
    ["airframe", "cabin", "fuel"],
    {
      instance: [s],
      id: "parts.structure.rear-door-post.009",
      color: "#5C6E7E",
      name: "Rear door post",
      note: "Rear door post bulkhead at FS 65.30 with the main gear forgings at its base (POH 7-5, 6-15); the fuel manifold from each tank runs down inside it (POH 7-38).",
    },
  );
  part(() => box(0.1, 0.05, 0.16), ["airframe", "gear"], {
    instance: [s],
    id: "parts.structure.main-gear-bulkhead-forging.010",
    pos: P3(65, s * 13, 28),
    color: "#E0522B",
    name: "Main gear bulkhead / forging",
    note: "Takes the spring-steel main gear leg at the base of the rear door post (POH 7-5).",
  });
  part(() => new THREE.TorusGeometry(0.02, 0.006, 6, 12), ["airframe"], {
    instance: [s],
    id: "parts.structure.wing-tiedown-ring.011",
    pos: PV(wingP(s * Z(100), FRONT_SPAR + 0.08, -1).add(V(0, -0.03, 0))),
    color: "#8C959C",
    name: "Wing tiedown ring",
    note: "Wing, tail and nose tiedown fittings: 700 lb ropes or chains (POH 8-10).",
    ext: true,
    pin: s > 0,
  });
});
part(() => new THREE.TorusGeometry(0.02, 0.006, 6, 12), ["airframe"], {
  id: "parts.structure.tail-tiedown-ring.012",
  pos: P3(250, 0, 41.2),
  color: "#8C959C",
  name: "Tail tiedown ring",
  note: "Tail tiedown under the tailcone; the tail rests on it when the nose is raised by pressing on a tailcone bulkhead — never on the stabilizer (POH 8-10).",
  ext: true,
  pin: true,
});
(
  [
    ["row-001", 139.65],
    ["row-002", 171.65],
  ] as const
).forEach(([rowKey3, fs], i) =>
  part(() => cyl(0.012, 0.01, "z"), ["airframe"], {
    id: "parts.structure.leveling-screws.013",
    instance: [rowKey3],
    pos: PV(onSkin(X(fs), Y(50), -1, 1.01)),
    color: "#E0B040",
    name: "Leveling screws",
    note: "Left side of the tailcone at FS 139.65 and 171.65; lateral leveling uses the upper door sills (POH 6-6, 8-11).",
    ext: true,
    pin: i === 0,
  }),
);
part(rearRoofGeo, ["airframe", "cabin"], {
  id: "parts.structure.rear-window.014",
  color: "#141B22",
  fairing: true,
  name: "Rear window",
  note: "Fixed wraparound rear window over the tailcone behind the wing; with the rear side windows it can't be opened (POH 7-26).",
  ext: true,
  pin: true,
});
[1, -1].forEach((s) => {
  // refueling steps and assist handles on the forward fuselage sides, arm 15.2 (POH 6-24, 4-6)
  part(() => box(0.1, 0.012, 0.05), ["airframe", "fuel"], {
    instance: [s],
    id: "parts.structure.refueling-step.015",
    pos: PV(onSkin(X(15.2), Y(38), s, 1.0).add(V(0, 0, s * 0.02))),
    color: "#5C666E",
    name: "Refueling step",
    note: "Steps on both sides of the forward fuselage with an assist handle above; they simplify access to the upper wing for fuel checks and refueling (POH 4-6, 6-24).",
    ext: true,
    pin: s > 0,
  });
  part(
    () =>
      tubeGeo(
        [
          PV(onSkin(X(13.6), Y(57.5), s, 1.0)),
          PV(onSkin(X(14.5), Y(58.1), s, 1.0).add(V(0, 0, s * 0.03))),
          PV(onSkin(X(16.1), Y(58.1), s, 1.0).add(V(0, 0, s * 0.03))),
          PV(onSkin(X(17), Y(57.5), s, 1.0)),
        ],
        0.007,
      ),
    ["airframe", "fuel"],
    {
      instance: [s],
      id: "parts.structure.assist-handle.016",
      color: "#8C959C",
      name: "Assist handle",
      note: "Handle above the refueling step, arm 15.2 (POH 6-24).",
      ext: true,
      pin: s > 0,
    },
  );
});
part(() => box(0.06, 0.04, 0.005), ["airframe", "cabin"], {
  id: "parts.structure.identification-plate.017",
  pos: PV(onSkin(X(200), Y(50), -1, 1.01)),
  color: "#B8A46A",
  name: "Identification plate",
  note: "On the aft left tailcone; a secondary plate is on the lower part of the left forward door post (POH 8-4).",
  ext: true,
  pin: true,
});

registerInternalStructure(CAT, AF, {
  ribs: [
    ["tank-root", TANK_BL[0]],
    ["tank-inner", 40.12],
    ["tank-middle", 56.78],
    ["tank-outer", 72.44],
    ["tank-end", TANK_BL[1]],
    ["strut", 100],
    ["aileron-inner", 118],
    ["spar-end", 136],
    ["outer-mid", 154],
    ["outer", 172],
    ["outer-end", 190],
    ["tip", 208],
  ],
  tank: TANK_BL,
  attachBL,
  flapChord: FLAP_C,
  aileronChord: AIL_C,
  tailStart: 134,
  frames: [
    ["forward", 140],
    ["forward-mid", 156],
    ["middle", 172],
    ["aft-mid", 185.5],
    ["aft", 199],
    ["stabilizer", 209],
    ["end", 230.18],
  ],
  strutPost: [29.5, 29],
  gearPost: [65, 29],
  mount: [14, 38, 58],
  reference: "182SMM14 6-15-00 Figs. 1–2 and 51-10-00 p. 1.",
});

/* ---------- cockpit: panel, pedestal, seats ---------- */
/** The padded hood spans the panel and runs forward to the windshield. Outline is a visual fit to cabin photographs. */
const HOOD: GlareshieldSpec = {
  fuse: FUSE,
  lip: [
    [0, 0.427],
    [0.25, 0.422],
    [0.37, 0.41],
    [0.425, 0.394],
  ],
  pad: 0.013,
  aft: X(19),
  root: X(16.6),
  cover: [
    [X(15.5), 0.425],
    [X(13), 0.391],
    [X(9), 0.348],
    [X(6.5), 0.325],
  ],
  coverLow: 0.2,
  crown: 0.12,
  panel: { x: X(17) - 0.0175, depth: 0.025, bottom: Y(41.5), fill: 0.97 },
};
part(() => lippedPanelGeo(HOOD), ["avionics", "cabin"], {
  id: "parts.structure.instrument-panel.018",
  color: "#2B3238",
  name: "Instrument panel",
  note: "Figure 7-2: PFD, GMA 1347 audio panel and MFD across the top; standby airspeed, attitude and altimeter, then the KAP 140, then throttle / propeller / mixture down the centre; switch, dimming and breaker panels at the lower left; ELT switch and Hobbs at the upper right (POH 7-10 – 7-14).",
});
part(() => glareshieldGeo(HOOD), ["cabin"], {
  id: "parts.structure.glareshield.019",
  color: "#20262B",
  name: "Glareshield",
  note: "Placard above the PFD: MANEUVERING SPEED – 110 KIAS (POH 2-20). The forward avionics fan blows warm air up the windshield through a screen in it (POH 7-69, 3-20).",
});
part(
  () => {
    // The housing needs an opening around the horizontal wheel; a solid box would bury its rim.
    // Keep the existing pedestal envelope, with an illustrative access slot derived from the wheel mount.
    const center = P3(21.5, 0, 33.5);
    const slotY = RUD_TRIM.wheel[1] - center[1],
      lo = slotY - 0.017,
      hi = slotY + 0.017,
      back = RUD_TRIM.wheel[0] - RUD_TRIM.r + 0.012 - center[0];
    return mergeGeos([
      box(0.28, 0.19 - hi, 0.15).translate(0, (hi + 0.19) / 2, 0),
      box(0.28, lo + 0.19, 0.15).translate(0, (lo - 0.19) / 2, 0),
      box(0.14 - back, hi - lo, 0.15).translate((back + 0.14) / 2, slotY, 0),
    ]);
  },
  ["cabin", "fuel"],
  {
    id: "parts.structure.center-pedestal.020",
    pos: P3(21.5, 0, 33.5),
    color: "#39424A",
    fairing: true,
    name: "Center pedestal",
    note: "Elevator and rudder trim wheels and indicators, cowl flap lever, 12V outlet, AUX AUDIO IN jack and microphone bracket; the fuel selector handle is at its base (POH 7-12). Housing and wheel-access opening dimensions are illustrative.",
  },
);
(
  [
    [
      "row-001",
      41.5,
      -11,
      "Pilot seat",
      "Vertically adjusting crew seat: fore/aft handle below the centre of the frame, height crank under the right corner, seat-back release at the front centre (POH 7-21, 7-22). Occupant CG range FS 32–50 (POH 6-14).",
    ],
    [
      "row-002",
      41.5,
      11,
      "Front passenger seat",
      "Same as the pilot's seat. Front occupants at arm 37 for loading (POH 6-14).",
    ],
    [
      "row-003",
      82,
      0,
      "Rear bench seat",
      "Fixed one-piece bottom with an infinitely adjustable split back; rear passengers at arm 74. It can be removed to carry cargo (POH 7-22, 6-14).",
    ],
  ] as [string, number, number, string, string][]
).forEach(([rowKey4, fs, bl, name, note], i) => {
  const w = i === 2 ? 0.86 : 0.42;
  const size: SeatSize = {
    length: 0.5,
    width: w,
    backHeight: 0.64,
    backWidth: w * 0.92,
    backDepth: 0.09,
    head: 0.15,
    places: i === 2 ? 2 : undefined,
  };
  part(() => seatCushion(size), ["cabin"], {
    id: "parts.structure.part.021",
    instance: [rowKey4],
    pos: P3(fs, bl, 32.5),
    color: SEAT_LEATHER,
    name,
    note,
    pin: true,
  });
  part(() => seatBackrest(size), ["cabin"], {
    id: "parts.structure.part.022",
    instance: [rowKey4],
    pos: P3(fs + 11, bl, 45.5),
    rot: [0, 0, 0.18],
    color: SEAT_LEATHER,
    name,
    note,
  });
  part(
    () =>
      mergeGeometries([
        cushionInserts(size).translate(...P3(fs, bl, 32.5)),
        backInserts(size)
          .rotateZ(0.18)
          .translate(...P3(fs + 11, bl, 45.5)),
      ])!,
    ["cabin"],
    { id: "parts.structure.seat-upholstery", instance: rowKey4, color: SEAT_INSERT },
  );
});
