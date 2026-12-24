// Frozen row keys identify authored members; preserve these tokens when inserting, moving or reshaping a row.
/** C172S catalogue: structure (firewall, baggage walls, spars, struts, door posts, tiedowns, steps) and the cockpit panel, pedestal and seats. */
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glareshieldGeo, lippedPanelGeo, type GlareshieldSpec } from "@/lib/glareshield";
import { SEAT_INSERT, SEAT_LEATHER } from "../../cessna/cabin-trim";
import { backInserts, cushionInserts, seatBackrest, seatCushion, type SeatSize } from "@/lib/seats";
import * as THREE from "three";
import { FRONT_SPAR, REAR_SPAR } from "../../cessna/airframe";
import { registerInternalStructure, spar } from "../../cessna/internal-structure";
import { V } from "@/lib/math";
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

/* ---------- structure ---------- */
const attachBL = 21;
part(() => planeRing(X(0)), ["airframe", "engine"], {
  id: "parts.structure.firewall-fs-0-datum.001",
  plate: true,
  pin: true,
  name: "Firewall — FS 0 (datum)",
  note: "Reference datum: lower portion of the front face of the firewall (POH 2-9). Battery, J-box and external-power receptacle are on its left forward side.",
});
// IPC 53-20-01 Fig. 01: the baggage extension is reached through the forward frame.
part(
  () => {
    const x = X(108);
    const outline = AF.fRing(x, 0.965).map((p) => new THREE.Vector2(-p.z, p.y));
    const profile = new THREE.Shape(outline);
    // The sill meets the raised extension floor. Taper the opening with the fuselage sides.
    const sides = [33.5, 35, 40, 47, 53, 55].map((h) => AF.skin(108, h, 1, 0.86));
    profile.holes.push(
      new THREE.Path([
        ...sides.map((p) => new THREE.Vector2(p.z, p.y)),
        ...sides.reverse().map((p) => new THREE.Vector2(-p.z, p.y)),
      ]),
    );
    for (const [bl, h, radius] of [
      [-10, 60, 0.048],
      [-3.8, 61.5, 0.075],
      [3.8, 61.5, 0.075],
      [10, 60, 0.048],
    ]) {
      const hole = new THREE.Path();
      hole.absarc(Z(bl), Y(h), radius, 0, 2 * Math.PI, true);
      profile.holes.push(hole);
    }
    return new THREE.ExtrudeGeometry(profile, { depth: 0.018, bevelEnabled: false, curveSegments: 8 })
      .translate(0, 0, -0.009)
      .rotateY(Math.PI / 2)
      .translate(x, 0, 0);
  },
  ["airframe", "cabin"],
  {
    id: "parts.structure.aft-baggage-wall-fs-108.002",
    color: "#94A7AF",
    pin: true,
    name: "Baggage extension frame — FS 108",
    note: "The opening leads from baggage area A into area B. Area B extends to FS 142 and holds up to 50 lb, with a combined A and B limit of 120 lb (POH 2-8, 6-13). Opening and lightening-hole dimensions approximate (IPC 53-20-01 Fig. 01).",
  },
);
part(() => planeRing(X(142), 0.97), ["airframe", "cabin"], {
  id: "parts.structure.aft-baggage-wall-fs-142.003",
  plate: true,
  name: "Aft baggage wall — FS 142",
  note: "End of baggage area B. ELT and the remote avionics sit aft of the cabin partition.",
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
    id: "parts.structure.part.004",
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
      id: "parts.structure.wing-front-spar.005",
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
      id: "parts.structure.wing-rear-spar-partial-span.006",
      color: "#3D5A73",
      name: "Wing rear spar (partial span)",
      note: "The aft spars are partial-span spars with wing-to-fuselage fittings (POH 7-5).",
      pin: s > 0,
    },
  );
  // lift strut: base of the forward door post → front spar at about BL 99 (Fig 1-1)
  const lo = PV(onSkin(X(30), Y(29.5), s, 1.0)),
    hi = PV(wingP(s * Z(99), FRONT_SPAR, -1).add(V(0, -0.02, 0)));
  part(() => strutGeo(lo, hi, 0.15, 0.04), ["airframe"], {
    instance: [s],
    id: "parts.structure.wing-strut.007",
    color: "#E9EDF0",
    name: "Wing strut",
    note: "One streamlined lift strut per side from the fitting at the base of the forward door post to the front spar (POH 7-5). Use the struts as push points when moving the airplane by hand (POH 7-22).",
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
      id: "parts.structure.part.008",
      instance: [s, rowKey2],
      pos: p,
      color: "#E0522B",
      name: i ? "Strut-to-wing fitting" : "Strut-to-fuselage fitting",
      note: i
        ? "On the wing front spar."
        : "Bulkhead with attach fittings at the base of the forward door post (POH 7-5).",
      ext: true,
    }),
  );
  part(
    () => tubeGeo([PV(onSkin(X(30.8), Y(30), s, 0.955)), PV(onSkin(X(31.6), Y(76), s, 0.955))], 0.012),
    ["airframe", "cabin"],
    {
      instance: [s],
      id: "parts.structure.forward-door-post.009",
      color: "#5C6E7E",
      name: "Forward door post",
      note: "Strut attach fitting at its base; aileron cables and fuel lines run inside it.",
    },
  );
  part(
    () => tubeGeo([PV(onSkin(X(65.3), Y(30), s, 0.955)), PV(onSkin(X(65.3), Y(76.5), s, 0.955))], 0.012),
    ["airframe", "cabin"],
    {
      instance: [s],
      id: "parts.structure.rear-door-post.010",
      color: "#5C6E7E",
      name: "Rear door post",
      note: "Main gear bulkhead and forgings at its base (POH 7-5).",
    },
  );
  part(() => box(0.1, 0.05, 0.16), ["airframe", "gear"], {
    instance: [s],
    id: "parts.structure.main-gear-bulkhead-forging.011",
    pos: P3(61, s * 13, 28),
    color: "#E0522B",
    name: "Main gear bulkhead / forging",
    note: "Takes the spring-steel main gear leg at the base of the rear door post (POH 7-5).",
  });
  part(() => new THREE.TorusGeometry(0.02, 0.006, 6, 12), ["airframe"], {
    instance: [s],
    id: "parts.structure.wing-tiedown-ring.012",
    pos: PV(wingP(s * Z(99), FRONT_SPAR + 0.08, -1).add(V(0, -0.03, 0))),
    color: "#8C959C",
    name: "Wing tiedown ring",
    note: "Wing, tail and nose tiedowns: 700 lb rope or chain (POH 8-10).",
    ext: true,
  });
});
part(() => new THREE.TorusGeometry(0.02, 0.006, 6, 12), ["airframe"], {
  id: "parts.structure.tail-tiedown-ring.013",
  pos: P3(250, 0, 42.9),
  color: "#8C959C",
  name: "Tail tiedown ring",
  note: "Tail tiedown under the tailcone; the tail rests on it when the nose is raised (POH 8-10).",
  ext: true,
  pin: true,
});
(
  [
    ["row-001", 108],
    ["row-002", 142],
  ] as const
).forEach(([rowKey3, fs], i) =>
  part(() => cyl(0.012, 0.01, "z"), ["airframe"], {
    id: "parts.structure.leveling-screws.014",
    instance: [rowKey3],
    pos: PV(onSkin(X(fs), Y(52), -1, 1.01)),
    color: "#E0B040",
    name: "Leveling screws",
    note: "Left side of the tailcone at FS 108.00 and 142.00; lateral leveling uses the upper door sills (POH 6-4).",
    ext: true,
    pin: i === 0,
  }),
);
part(rearRoofGeo, ["airframe", "cabin"], {
  id: "parts.structure.rear-window.015",
  color: "#26323C",
  fairing: true,
  name: "Rear window",
  note: "Fixed wraparound rear window over the tailcone behind the wing; with the rear side windows it is not openable (POH 7-28).",
  ext: true,
});
[1, -1].forEach((s) => {
  // refueling steps and assist handles on the forward fuselage sides, arm 16.3 (POH 6-22 equipment list 53-01-S, walkaround 4-6 NOTE)
  part(() => box(0.1, 0.012, 0.05), ["airframe", "fuel"], {
    instance: [s],
    id: "parts.structure.refueling-step.016",
    pos: PV(onSkin(X(16.3), Y(40), s, 1.0).add(V(0, 0, s * 0.02))),
    color: "#5C666E",
    name: "Refueling step",
    note: "Steps on both sides of the forward fuselage with an assist handle above; use them to reach the upper wing for fuel checks and refueling (POH 4-6).",
    ext: true,
    pin: s > 0,
  });
  part(
    () =>
      tubeGeo(
        [
          PV(onSkin(X(14.6), Y(57), s, 1.0)),
          PV(onSkin(X(15.5), Y(57.6), s, 1.0).add(V(0, 0, s * 0.03))),
          PV(onSkin(X(17.1), Y(57.6), s, 1.0).add(V(0, 0, s * 0.03))),
          PV(onSkin(X(18), Y(57), s, 1.0)),
        ],
        0.007,
      ),
    ["airframe", "fuel"],
    {
      instance: [s],
      id: "parts.structure.assist-handle.017",
      color: "#8C959C",
      name: "Assist handle",
      note: "Handle above the refueling step, arm 16.3 (POH 6-22).",
      ext: true,
      pin: s > 0,
    },
  );
});
part(() => box(0.06, 0.04, 0.005), ["airframe", "cabin"], {
  id: "parts.structure.identification-plate.018",
  pos: PV(onSkin(X(200), Y(52), -1, 1.01)),
  color: "#B8A46A",
  name: "Identification plate",
  note: "On the aft left tailcone; Finish and Trim plate on the lower left forward doorpost (POH 8-4).",
  ext: true,
});

registerInternalStructure(CAT, AF, {
  ribs: [
    ["root", 23.625],
    ["tank-root", TANK_BL[0]],
    ["tank-inner", 40.08],
    ["tank-outer", 51.5],
    ["tank-end", TANK_BL[1]],
    ["inner-panel", 70.875],
    ["flap-outer", 85.375],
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
  tailStart: 142,
  frames: [
    ["middle", 178],
    ["stabilizer", 205.812],
    ["aft", 228.687],
  ],
  strutPost: [30, 30],
  gearPost: [61, 30],
  mount: [13, 40, 58],
  reference: "172RMM 6-15-00 Figs. 1–2 and 172RPC24 Chs. 53, 57.",
});

/* ---------- cockpit: panel, pedestal, seats ---------- */
/** The padded hood spans the panel and runs forward to the windshield. Outline is a visual fit to cabin photographs. */
const HOOD: GlareshieldSpec = {
  fuse: FUSE,
  lip: [
    [0, 0.455],
    [0.25, 0.452],
    [0.38, 0.443],
    [0.45, 0.428],
  ],
  pad: 0.014,
  aft: X(18.8),
  root: X(16.4),
  cover: [
    [X(15.2), 0.462],
    [X(13), 0.447],
    [X(9.5), 0.424],
    [X(7), 0.41],
  ],
  coverLow: 0.3,
  crown: 0.12,
  panel: { x: X(16.8) - 0.0175, depth: 0.025, bottom: Y(44.5), fill: 0.97 },
};
part(() => lippedPanelGeo(HOOD), ["avionics", "cabin"], {
  id: "parts.structure.instrument-panel.019",
  color: "#2B3238",
  name: "Instrument panel",
  note: "Figure 7-2 Sheet 1 (serials 172S10656 thru 172S12700): PFD, audio panel, MFD; standby airspeed, attitude and altimeter below; switch and breaker panels lower left.",
});
part(() => glareshieldGeo(HOOD), ["cabin"], {
  id: "parts.structure.glareshield.020",
  color: "#20262B",
  name: "Glareshield",
  note: "Placard above the PFD: MANEUVERING SPEED: 105 KIAS (POH 2-26).",
});
part(() => box(0.26, 0.5, 0.2), ["cabin", "fuel"], {
  id: "parts.structure.center-pedestal.021",
  pos: P3(20.5, 0, 35.5),
  color: "#39424A",
  fairing: true,
  name: "Center pedestal",
  note: "Elevator trim wheel and position indicator, fuel shutoff knob, fuel selector at its base, 12 V outlet, hand mic (POH 7-13).",
});
(
  [
    [
      "row-001",
      42,
      -10,
      "Pilot seat",
      "Vertically adjusting crew seat: fore/aft handle under the center of the frame, height crank under the right corner, seat-back angle button (POH 7-24).",
    ],
    [
      "row-002",
      42,
      10,
      "Front passenger seat",
      "Same as the pilot seat. Average occupant CG FS 37 (range 34–46) (POH 6-10).",
    ],
    [
      "row-003",
      79.5,
      0,
      "Rear bench seat",
      "Fixed one-piece bottom, three-position reclining back; rear passengers FS 73 (POH 7-24, 6-13).",
    ],
  ] as [string, number, number, string, string][]
).forEach(([rowKey4, fs, bl, name, note], i) => {
  const w = i === 2 ? 0.82 : 0.4;
  const size: SeatSize = {
    length: 0.48,
    width: w,
    backHeight: 0.62,
    backWidth: w * 0.92,
    backDepth: 0.09,
    head: 0.15,
    places: i === 2 ? 2 : undefined,
  };
  part(() => seatCushion(size), ["cabin"], {
    id: "parts.structure.part.022",
    instance: [rowKey4],
    pos: P3(fs, bl, 33),
    color: SEAT_LEATHER,
    name,
    note,
    pin: true,
  });
  part(() => seatBackrest(size), ["cabin"], {
    id: "parts.structure.part.023",
    instance: [rowKey4],
    pos: P3(fs + 10.5, bl, 45.5),
    rot: [0, 0, 0.18],
    color: SEAT_LEATHER,
    name,
    note,
  });
  part(
    () =>
      mergeGeometries([
        cushionInserts(size).translate(...P3(fs, bl, 33)),
        backInserts(size)
          .rotateZ(0.18)
          .translate(...P3(fs + 10.5, bl, 45.5)),
      ])!,
    ["cabin"],
    { id: "parts.structure.seat-upholstery", instance: rowKey4, color: SEAT_INSERT },
  );
});
