import { TAIL_PAINT_BOX, paintTail } from "../geometry";
import { STRIP_SPANS, stallStrip } from "../stall-strip";
import { mergeGeos, tubeGeo, sided } from "@/lib/geometry";
import { D2R, V, toVec3 } from "@/lib/math";
import {
  AIL,
  ELEV_HINGE_X,
  EF,
  FIN_TOP,
  FLAP,
  HF,
  HZ,
  RUD_BOT,
  SSPAN,
  SY,
  af,
  box,
  cyl,
  fC,
  fLE,
  finCut,
  finSec,
  hingeX,
  rudHs,
  sC,
  sLE,
  stabSec,
  wC,
  wLE,
  wT,
  wY,
  wingP,
  wingSec,
} from "../geometry";
import { live } from "../model";
import { TAB } from "../rig";
import { part, surfacePivot, surface, onSurf } from "./catalogue";

/* ---------- control surfaces (pivot on their hinge lines) ---------- */
const hp = (s: number, z: number, xc: number) => {
  const c = wC(z),
    [u, l] = af(xc, wT(z), 0.04);
  return V(wLE(z) - xc * c, wY(z) + ((u + l) / 2) * c, s * z);
};
[1, -1].forEach((s) => {
  const side = s > 0 ? "R" : "L",
    nm = s > 0 ? "Right" : "Left";
  const fz = [FLAP.z0, 1.8, 2.6, 3.4, FLAP.z1],
    az = [AIL.z0, 4.6, 5.2, AIL.z1];
  surface(
    "flap" + side,
    () =>
      sided(
        fz.map((z) => wingSec(s * z, FLAP.hinge, 1)),
        s,
      ),
    hp(s, fz[0], FLAP.hinge),
    hp(s, fz[4], FLAP.hinge),
    ["flaps", "controls"],
    nm + " flap",
    "GFRP/CFRP sandwich on 6 hinges (roll-pinned hinge pins in aluminium brackets). UP 0° · T/O 20° · LDG 42° (TCDS). The wing bellcrank drives the horn through a short push rod (AFM 7-5, AMM 27-50-00 Fig. 2).",
  );
  surface(
    "ail" + side,
    () =>
      sided(
        az.map((z) => wingSec(s * z, AIL.hinge, 1)),
        s,
      ),
    hp(s, az[0], AIL.hinge),
    hp(s, az[3], AIL.hinge),
    ["controls"],
    nm + " aileron",
    "GFRP/CFRP sandwich on 4 hinges. Differential: up 20°, down 13° (TCDS). A steel push rod with a rod-end bearing drives the aluminium horn, held by 3 screws (AFM 7-4).",
  );
});
{
  // A schematic 8 mm slot behind the fixed leading corner clears the horn through its full travel.
  const ez = [-SSPAN, -1.61, -1.59, -1.55, -HZ - 0.002],
    eh = [-HZ, -1.0, -0.5, 0, 0.5, 1.0, HZ],
    eo = [HZ + 0.002, 1.55, 1.59, 1.61, SSPAN];
  surface(
    "elev",
    () => [
      ...ez.map((z) => stabSec(z, HF + 0.008 / sC(z), 1)),
      ...TAB.notch(eh, EF),
      ...eo.map((z) => stabSec(z, HF + 0.008 / sC(z), 1)),
    ],
    V(ELEV_HINGE_X, SY, -SSPAN),
    V(ELEV_HINGE_X, SY, SSPAN),
    ["controls"],
    "Elevator",
    "One-piece GFRP sandwich elevator on 5 hinges at the top of the T-tail, horn-balanced at the tips. Up 18°, down 16° (TCDS, 1,200 kg rigging). Carries the trim tab.",
  );
}
surface(
  "rudder",
  () => rudHs.map((h) => finSec(h, finCut(h), 1)),
  V(hingeX(RUD_BOT), RUD_BOT, 0),
  V(hingeX(FIN_TOP), FIN_TOP, 0),
  ["controls"],
  "Rudder",
  "GFRP sandwich. Upper hinge is one bolt; the lower bearing bracket holds the rudder stops. Left 24°, right 26° with long-range tanks (TCDS). Cable-driven.",
  { box: TAIL_PAINT_BOX, skin: paintTail },
);

/* ---------- control-surface details ---------- */
const wickNote =
  "Static discharger: bleeds static charge off the trailing edge. Seven are installed and all seven are required for IFR (AFMS p. 21). Exact placement not in the documents.";
const WICK = "#2A2F33";
[1, -1].forEach((s) => {
  const side = s > 0 ? "R" : "L";
  onSurf("ail" + side, wingP(s * 5.0, 1.0, 0).add(V(-0.05, 0, 0)), () => cyl(0.004, 0.12, "x", 6), {
    instance: [s],
    id: "parts.surfaces.static-discharger.001",
    color: WICK,
    name: "Static discharger",
    note: wickNote,
    ext: true,
    pin: s > 0,
  });
  part(() => cyl(0.004, 0.12, "x", 6), ["controls"], {
    instance: [s],
    id: "parts.surfaces.static-discharger.002",
    pos: toVec3(wingP(s * 5.9, 1.0, 0).add(V(-0.05, 0, 0))),
    color: WICK,
    name: "Static discharger",
    note: wickNote,
    ext: true,
  });
  onSurf("elev", V(ELEV_HINGE_X - 0.27, SY, s * 1.5), () => cyl(0.004, 0.11, "x", 6), {
    instance: [s],
    id: "parts.surfaces.static-discharger.003",
    color: WICK,
    name: "Static discharger",
    note: wickNote,
    ext: true,
  });
  (
    [
      ["member-1", 1.6],
      ["member-2", 2.0],
      ["member-3", 2.4],
      ["member-4", 2.8],
      ["member-5", 3.2],
      ["member-6", 3.6],
    ] as const
  ).forEach(([instance1, z], i) =>
    part(() => box(0.11, 0.035, 0.02), ["flaps"], {
      id: "parts.surfaces.flap-hinge-bracket.004",
      instance: [instance1, s],
      pos: toVec3(wingP(s * z, FLAP.hinge, -1).add(V(-0.02, -0.02, 0))),
      color: "#C9D0D5",
      name: "Flap hinge bracket",
      note: "Aluminium hinge bracket; the hinge pin is held by a roll pin — a lost roll pin can let the hinge pin walk out (AFM 7-5). Six hinges per flap; span positions are illustrative (stations not supplied in the AFM).",
      ext: true,
      pin: s > 0 && i === 0,
    }),
  );
  (
    [
      ["member-1", 4.1],
      ["member-2", 4.5],
      ["member-3", 4.95],
      ["member-4", 5.35],
    ] as const
  ).forEach(([instance2, z], i) =>
    part(() => box(0.09, 0.03, 0.02), ["controls"], {
      id: "parts.surfaces.aileron-hinge.005",
      instance: [instance2, s],
      chan: ["aileron"],
      pos: toVec3(wingP(s * z, 0.79, -1).add(V(-0.02, -0.02, 0))),
      color: "#C9D0D5",
      name: "Aileron hinge",
      note: "One of 4 hinges per aileron (hinge pin in an aluminium bracket, roll-pinned). Walk-around: aileron hinges and safety pin, no foreign objects in the aileron paddle (AFM 4A-7).",
      ext: true,
      pin: s > 0 && i === 0,
    }),
  );
  // stall strips: 2 per wing (AFM 4A-7)
  (
    [
      ["member-1", "inboard"],
      ["member-2", "outboard"],
    ] as const
  ).forEach(([instance3, section], i) => {
    const [start, end] = STRIP_SPANS[section];
    part(() => stallStrip(s, section), ["airframe"], {
      id: "parts.surfaces.stall-strips.006",
      instance: [instance3, s],
      pos: toVec3(wingP((s * (start + end)) / 2, 0, 0)),
      color: "#8C959C",
      solidColor: "#E8E9E8",
      name: "Stall strips",
      note:
        section === "inboard"
          ? "Inboard leading-edge stall strip. Its marked bore locates the fuel measuring device (AFM 4A-7, 7-38)."
          : "Short outboard leading-edge stall strip. Inspect both strips on each wing during preflight (AFM 4A-7–8).",
      ext: true,
      pin: s > 0 && i === 0,
    });
  });
  part(() => box(0.18, 0.012, 0.16), ["airframe", "cabin"], {
    instance: [s],
    id: "parts.surfaces.wing-step.007",
    pos: toVec3(wingP(s * 0.75, 0.45, 1).add(V(0, 0.008, 0))),
    color: "#30363B",
    name: "Wing step",
    note: "Walkway step on each stub wing; you board over the wing. Its unpainted latch areas are the grounding points for refuelling (AFM 4A-40).",
    ext: true,
    pin: s > 0,
  });
  part(() => cyl(0.012, 0.03), ["airframe"], {
    instance: [s],
    id: "parts.surfaces.tie-down-eyelet.008",
    pos: toVec3(wingP(s * 5.4, 0.45, -1).add(V(0, -0.02, 0))),
    color: "#9AA3AA",
    name: "Tie-down eyelet",
    note: "An M8 eyelet can be screwed in near each wing tip; the tail tie-down is a hole in the fin (AFM 8-7).",
    ext: true,
  });
});
onSurf("rudder", V(fLE(0.3) - fC(0.3) - 0.04, 0.3, 0), () => cyl(0.004, 0.11, "x", 6), {
  id: "parts.surfaces.static-discharger.009",
  color: WICK,
  name: "Static discharger",
  note: wickNote,
  ext: true,
});
[1, -1].forEach((s) =>
  onSurf("elev", V(sLE(1.53) - 0.36 * sC(1.53), SY, s * 1.53), () => box(0.05, 0.02, 0.06), {
    instance: [s],
    id: "parts.surfaces.elevator-horn-balance.010",
    color: "#6E7A84",
    name: "Elevator horn balance",
    ext: true,
    note: "The elevator tips reach forward of the hinge line (horn balance), reducing stick forces and helping prevent flutter.",
    pin: s > 0,
  }),
);
onSurf("rudder", V(fLE(0.0) - fC(0.0) - 0.03, 0.0, 0), () => box(0.07, 0.12, 0.004), {
  id: "parts.surfaces.rudder-trim-tab.011",
  color: "#8C99A3",
  name: "Rudder trim tab",
  note: "Rudder trim tab — a walk-around item (visual inspection, AFM 4A-7). There is no cockpit rudder trim; the tab's type and position on the rudder are not in the documents, so it is shown as a fixed tab. The GFC 700 out-of-trim check then means 'centre the ball with rudder'.",
  ext: true,
  pin: true,
});
// elevator trim tab rides on the elevator and turns about its own hinge with the trim position
{
  const pv = surfacePivot("elev"),
    axis = V(...TAB.axis);
  const tabPosition = toVec3(V(...TAB.pivot).sub(V(...pv)));
  const tabMotion: import("@/lib/catalogue").PartAnim = (m) => {
    const t = live.afcs.trim;
    m.quaternion.setFromAxisAngle(axis, (t > 0 ? t * 12 : t * 39) * D2R);
  };
  // Tail inspection, looking up at the two trim levers (AMM 27-38-00 Fig. 2; XLS Intro slides 13–14).
  for (const side of [-1, 1]) {
    const z = side * 0.021;
    part(
      () =>
        mergeGeos([
          tubeGeo(
            [
              [-0.022, -0.001, z],
              [-0.014, -0.029, z],
              [0.008, -0.037, z],
            ],
            0.0035,
          ),
          cyl(0.005, 0.012, "z", 6).translate(0.008, -0.037, z),
        ]),
      ["controls"],
      {
        id: "parts.surfaces.trim-tab-crank",
        instance: [side],
        name: side < 0 ? "Trim cable lever" : "Trim damper lever",
        parent: "surf:elev",
        pos: tabPosition,
        anim: tabMotion,
        chan: ["elevator"],
        ext: true,
        color: "#8B9293",
      },
    );
  }
  part(
    () =>
      mergeGeos([
        cyl(0.007, 0.053, "z").translate(0.008, -0.037, 0),
        cyl(0.009, 0.014, "z").translate(0.008, -0.037, 0.026),
      ]),
    ["controls"],
    {
      id: "parts.surfaces.trim-friction-damper",
      name: "Trim friction damper",
      parent: "surf:elev",
      pos: tabPosition,
      anim: tabMotion,
      chan: ["elevator"],
      ext: true,
      color: "#9D9B88",
    },
  );
  part(
    () =>
      tubeGeo(
        [
          [0.009, -0.045, -0.003],
          [0.006, -0.044, 0.002],
          [0.002, -0.04, 0.006],
          [0.003, -0.033, 0.009],
          [0.009, -0.031, 0.011],
          [0.014, -0.036, 0.013],
          [0.013, -0.042, 0.014],
        ],
        0.001,
      ),
    ["controls"],
    {
      id: "parts.surfaces.trim-locking-wire",
      name: "Trim locking wire",
      parent: "surf:elev",
      pos: tabPosition,
      anim: tabMotion,
      chan: ["elevator"],
      ext: true,
      color: "#CCC8AC",
      note: "Locking wire at the trim linkage (AFM 4A-7; XLS Intro slide 13).",
    },
  );
  part(TAB.geo, ["controls"], {
    id: "parts.surfaces.elevator-trim-tab.012",
    parent: "surf:elev",
    chan: ["elevator"],
    pos: tabPosition,
    color: "#9F85E6",
    ext: true,
    pin: true,
    // nose-up trim puts the tab trailing edge down, so the air load holds the elevator trailing edge up (+ rotation = TE down)
    anim: tabMotion,
    name: "Elevator trim tab",
    note: "One GFRP tab in the middle of the elevator trailing edge, behind the top of the fin. Walk-around: visual inspection, check the locking wire (AFM 4A-7). Two cranked levers from the actuator bracket at the fin top drive it: the left one by the Bowden cable from the trim wheel (also moved by the GFC 700 trim servo), the right one through a friction damper that stops the tab fluttering if the cable fails (AMM 27-38-00). Tab travel with the elevator neutral: nose up 12° trailing edge down, nose down 39° trailing edge up (TCDS +12° / −39°). Span, chord and clearances are illustrative.",
  });
}
