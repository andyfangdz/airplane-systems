import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { densify, mergeGeos } from "@/lib/geometry";
import type { Vec3 } from "@/lib/math";
import {
  DOOR,
  FW,
  PANEL_X,
  ROLLBAR_X,
  WIN,
  box,
  cyl,
  fs,
  onSkin,
  sph,
  tubeGeo,
  ventGlassGeo,
  wingP,
} from "../geometry";
import { part, sim, rel, relTo } from "./catalogue";
import { CANOPY_HINGE, DOOR_HINGE, glazing } from "./airframe";
import type { PartAnim } from "@/lib/catalogue";
import { DEFROST_X, RB_NOZZLE } from "./cabin";

/* ---------- environment: heating & ventilation ---------- */
part(() => box(0.03, 0.08, 0.02), ["environment"], {
  id: "parts.environment.cabin-heat-lever.001",
  pos: [fs(1.87), -0.31, -0.035],
  color: "#E0522B",
  anim: (m) => {
    m.rotation.z = (sim().s.env.heat - 0.5) * 1.4;
  },
  name: "CABIN HEAT lever",
  note: "Left lever on the small centre console: up = heating ON, down = OFF (AFM 7-18). OFF dumps the heated air overboard at the bottom of the cowling.",
  pin: true,
});
part(() => box(0.03, 0.08, 0.02), ["environment"], {
  id: "parts.environment.defrost-floor-lever.002",
  pos: [fs(1.87), -0.31, 0.0],
  color: "#149C94",
  anim: (m) => {
    m.rotation.z = (sim().s.env.dist - 0.5) * 1.4;
  },
  name: "DEFROST / FLOOR lever",
  note: "Centre lever: up = airflow to the canopy (defrost), down = to the floor (AFM 7-18).",
  pin: true,
});
// on the engine side of the firewall (its overboard outlet is in the cowling); must match HV in flows.ts
part(() => box(0.08, 0.1, 0.12), ["environment"], {
  id: "parts.environment.heat-valve.003",
  pos: [FW + 0.045, -0.4, 0.12],
  color: "#E0522B",
  name: "Heat valve",
  note: "On the firewall: sends muffler-heated air through the firewall to the distributor valve, or overboard at the bottom of the cowling when OFF (AMM 21-00-00 pp. 1–3). Shown on the engine side; its position is approximate.",
  pin: true,
});
part(() => box(0.08, 0.1, 0.18), ["environment"], {
  id: "parts.environment.floor-defrost-distributor-valve.004",
  pos: [FW - 0.14, -0.42, 0.0],
  color: "#149C94",
  name: "Floor / defrost distributor valve",
  note: "Behind the firewall under the panel; the distribution lever splits the air between the canopy defrost outlet and the floor outlets.",
  pin: true,
});
// on top of the glareshield (y 0.20–0.26) along its forward edge, where the canopy starts
part(() => box(0.04, 0.012, 0.2), ["environment"], {
  id: "parts.environment.defrost-outlet.005",
  pos: [DEFROST_X, 0.248, 0],
  color: "#149C94",
  solidColor: "#33383E",
  name: "Defrost outlet",
  note: "Outlet at the base of the canopy, fed from the floor / defrost distributor: with the distribution lever up, air goes to the canopy to keep mist and frost off it (AFM 7-18). The outlet's position is approximate; AMM 21-00-00 pp. 1–3 describes its distributor and duct.",
});
[1, -1].forEach((s) =>
  part(() => sph(0.03), ["environment"], {
    instance: [s],
    id: "parts.environment.panel-air-nozzle.006",
    pos: [PANEL_X - 0.02, -0.03, s * 0.485],
    color: "#149C94",
    name: "Panel air nozzle",
    note: "OAM 40-099 movable nozzle at each panel end, fed by its own front-fuselage NACA hose; spherical nozzles open and close by twisting (AFM 7-12; AMM 21-00-00 p. 3).",
    pin: s > 0,
    fitted: () => sim().s.env.extraVents,
  }),
);
[1, -1].forEach((s) =>
  part(() => sph(0.025), ["environment"], {
    instance: [s],
    id: "parts.environment.roll-bar-air-nozzle.007",
    pos: [ROLLBAR_X, RB_NOZZLE.y, s * RB_NOZZLE.z],
    color: "#149C94",
    name: "Roll-bar air nozzle",
    note: "Spherical nozzles in the roll bar beside the front seats and on the central console above the passengers' heads (AFM 7-12).",
    pin: s > 0,
  }),
);
part(() => box(0.22, 0.012, 0.08), ["environment"], {
  id: "parts.environment.fresh-air-inlet-naca.008",
  pos: [fs(2.25), wingP(-0.85, 0.08, -1).y - 0.005, -0.85],
  color: "#149C94",
  name: "Fresh-air inlet (NACA)",
  note: "Fresh air enters through an inlet on the bottom of the left stub wing (Suppl. E7; AFM 4A-6 'air intake on lower surface'). A winter baffle may be fitted below 15 °C.",
  ext: true,
  pin: true,
});
const ventHinge = onSkin(fs(2.075), 0.015, -1, 1);
const ventAxis = onSkin(fs(1.99), 0.015, -1, 1)
  .sub(onSkin(fs(2.16), 0.015, -1, 1))
  .normalize();
const moveVent: PartAnim = (mesh) => {
  mesh.quaternion.setFromAxisAngle(ventAxis, sim().s.env.window ? 0.6 : 0);
};
part(() => rel(ventGlassGeo(), ventHinge.toArray()), ["environment", "cabin"], {
  ...glazing,
  id: "parts.environment.canopy-emergency-window.009",
  parent: "canopy",
  pos: relTo(ventHinge, CANOPY_HINGE),
  anim: moveVent,
  name: "Canopy emergency window",
  note: "Opening window on the left of the canopy for ventilation or as an emergency window; close it if the alternate static valve is open (AFM 7-17, 2-29).",
  pin: true,
});
part(
  () => {
    // A dark seal around the pane carries the catch, whose handle turns on a round boss at the upper edge.
    const seal = densify(WIN.vent, 0.02).map(([x, y]) => onSkin(x, y, -1, 0.995).sub(ventHinge).toArray() as Vec3);
    const at = onSkin(fs(2.075), 0.145, -1, 0.98).sub(ventHinge);
    return mergeGeos([
      tubeGeo([...seal, seal[0]], 0.0045),
      cyl(0.013, 0.012, "z", 20).translate(at.x, at.y, at.z),
      new RoundedBoxGeometry(0.052, 0.013, 0.012, 1, 0.005).translate(at.x - 0.014, at.y, at.z + 0.009),
    ]);
  },
  ["environment", "cabin"],
  {
    id: "parts.environment.vent-catch",
    name: "Emergency window catch",
    parent: "canopy",
    ext: true,
    color: "#535B60",
    pos: relTo(ventHinge, CANOPY_HINGE),
    anim: moveVent,
  },
);

/* ---------- canopy / door hardware ---------- */
part(() => box(0.04, 0.03, 0.12), ["cabin"], {
  id: "parts.environment.canopy-handle-left.010",
  parent: "canopy",
  pos: relTo(onSkin(fs(2.5), -0.03, -1, 1.02), CANOPY_HINGE),
  color: "#30363B",
  name: "Canopy handle (left)",
  ext: true,
  note: "Locks the front canopy; position 2 latches the bolts with a cooling gap (ground only). Optional key lock — the placard says it must be unlocked in flight (AFM 7-17, 2-31).",
  pin: true,
});
part(
  () =>
    tubeGeo(
      [
        [DOOR.x0 - 0.15, 0.25, -0.44],
        [DOOR.x0 - 0.25, -0.05, -0.47],
      ],
      0.01,
    ),
  ["cabin"],
  {
    id: "parts.environment.rear-door-gas-strut.011",
    name: "Rear door gas strut",
    note: "Gas-pressure damper that holds the rear door open; hold the door in strong wind (AFM 7-18).",
  },
);
part(() => box(0.04, 0.03, 0.05), ["cabin"], {
  id: "parts.environment.rear-door-safety-lever.012",
  parent: "door",
  pos: relTo(onSkin(fs(3.55), 0.0, -1, 0.9), DOOR_HINGE),
  color: "#C83A3A",
  name: "Rear door safety lever",
  note: "Extra lever against unintentional opening. Never try to lock the rear door in flight — it can come off; the airplane flies fine without it (AFM 7-18, 3-40).",
  pin: true,
});
