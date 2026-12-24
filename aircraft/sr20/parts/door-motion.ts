import { registerCabinTrim } from "@/lib/cabin-trim";
/** POH 11934-005 7-26/7-33; AMM 12137-002 52-10/52-30. Illustrative attachment geometry. */
import { DoubleSide, Vector2, Vector3 } from "three";
import { attachDoorParts, doorHardwareMotion, doorPoint, doorSeal, registerDoorPanels } from "@/lib/doors";
import { loft, mergeGeos, sweepGeo } from "@/lib/geometry";
import { mats } from "@/lib/materials";
import { sidePaintUV } from "@/lib/livery";
import { telescopingStrut } from "@/lib/strut";
import { DOORS, DOOR_SKIN, FUSE, WIN, SK, paintSkin, box, sectionSlab } from "../geometry";
import { useSR20 } from "../store";
import { CAT } from "./catalogue";
import { doorHardwarePoint } from "./doors";

export const DOOR_POSE: Record<string, number> = { L: 0, R: 0, bag: 0 };
export const doorTarget = (key: string) =>
  Number(useSR20.getState().s.lights[key === "L" ? "door" : key === "R" ? "doorR" : "bag"]);
registerDoorPanels(
  CAT,
  DOORS.map((door) => ({ ...door, edgeSeal: false })),
  DOOR_SKIN,
  ["doors", "cabin"],
  (g) => sidePaintUV(g, SK).setIndex(null),
  paintSkin,
);
for (const name of [
  "Cabin door perimeter seal",
  "Cabin door armrest",
  "Interior cabin door handle",
  "Exterior cabin door handle",
  "Cabin door key lock",
  "Upper aft door latch",
  "Lower aft door latch",
  "Cabin door latch pull cable",
  "Cabin door lower latch linkage",
])
  attachDoorParts(CAT, name, ["L", "R"]);
for (const name of ["Baggage door", "Baggage door key lock"]) attachDoorParts(CAT, name, ["bag"]);
for (const name of [
  "Interior cabin door handle",
  "Exterior cabin door handle",
  "Upper aft door latch",
  "Lower aft door latch",
])
  doorHardwareMotion(
    CAT.parts.filter((p) => p.name === name),
    (i) => !!doorTarget(i ? "R" : "L"),
    "z",
    0.8,
  );
// Reuse the original catalogue entries, with seals inset from the actual panel border.
for (const [i, p] of CAT.parts.filter((p) => p.name === "Cabin door perimeter seal").entries())
  p.geo = () => doorSeal(DOOR_SKIN, DOORS[i]);
CAT.parts.find((p) => p.name === "Baggage door")!.geo = () => doorSeal(DOOR_SKIN, DOORS[2]);

export const DOOR_STRUTS = [-1, 1].map((side, index) => {
  const door = DOORS[index],
    fixed = new Vector3(...doorHardwarePoint(1.85, 0.05, side, 0.12));
  const moving = new Vector3(...doorHardwarePoint(1.48, -0.03, side, 0.045));
  return telescopingStrut(CAT, {
    id: `door.${door.key}.strut`,
    name: "Cabin door gas strut",
    note: "Gas-charged strut between the fixed forward bracket and moving door (POH 7-33; AMM 52-10 Fig 52-10-1). Barrel, rod, ball joints and travel are illustrative; attachment points remain connected throughout opening.",
    sys: ["doors", "cabin"],
    fraction: () => DOOR_POSE[door.key],
    ends: (fraction) => ({ fixed: fixed.clone(), moving: doorPoint(door, moving, fraction) }),
    replace: CAT.parts.filter((p) => p.name === "Cabin door gas strut")[index],
  });
});

// Carry the floor past the pedals. Extend only the lining below the windshield
// forward, leaving the roof edge at its original station.
const toeBoard = 2.515,
  floor = -0.51,
  underside = -0.257;
// Up to the windshield's lower side edge, from its forward corner back to the roof lining.
// The lining is inset, so it stands 35 mm higher to cover the skin below the glass.
const sill = Array.from({ length: 11 }, (_, i) => {
  const x = 2.45 - 0.04 * i;
  return DOOR_SKIN.parameter(FUSE.onSkin(x, 0.155 + ((x - 1.93) * 0.12) / 0.52, 1, 1));
});
registerCabinTrim(CAT, FUSE, DOOR_SKIN, {
  aft: -0.62,
  front: toeBoard + 0.01,
  floor,
  liningOutline: [
    new Vector2(-0.62, -1),
    new Vector2(toeBoard + 0.01, -1),
    new Vector2(toeBoard + 0.01, sill[0].y),
    ...sill,
    new Vector2(2.05, 1),
    new Vector2(-0.62, 1),
  ],
  doors: DOORS,
  windows: [-1, 1].map((side) => ({ side, outline: DOOR_SKIN.outline(WIN.rear) })),
  note: "Fixed cabin trim and floor cover the systems installation beneath the seats and behind the sidewalls (POH 7-27–31; AMM 25-10). Openings follow the same source skin as the doors.",
});

// POH 7-26 and 7-65 place the park handle and crew outlets on the kick
// plates. Return the lower panel to the firewall above the moving pedals.
// Give the centre console a continuous chase up to the toe board.
CAT.part(
  () =>
    mergeGeos([
      sectionSlab(2.25, underside, -0.145, 0.928, 0.016),
      box(toeBoard - 2.25, 0.01, 1.142).translate((toeBoard + 2.25) / 2, underside + 0.005, 0),
      sectionSlab(toeBoard + 0.005, floor, underside + 0.015, 0.94, 0.01),
      box(toeBoard - 2.065, underside - floor, 0.18).translate((toeBoard + 2.065) / 2, (floor + underside) / 2, 0),
    ]),
  ["cabin", "airframe"],
  {
    id: "parts.door-motion.footwell-trim",
    name: "Crew footwell trim",
    color: "#484C50",
    fairing: true,
    note: "Kick plates carry the parking brake handle and crew floor outlets (POH 7-26, 7-65–66). The lower panel, console and firewall trim enclose the forward systems runs. Profiles and clearance are illustrative.",
  },
);

// Pull the perimeter inward in skin coordinates so the lining clears the
// fixed jamb during opening. Retain the exterior panel's window cutout.
// The panel travels with the door, revealing the two latch runs in X-ray.
const innerFinish = mats("#4F5052").on.clone();
innerFinish.side = DoubleSide;
const windowTrim = mats("#292B2F").on.clone();
windowTrim.side = DoubleSide;
for (const door of DOORS) {
  const window = door.window;
  if (!window) continue;
  const parent = `door:${door.key}`;
  // Close the window reveal between the two skins. Use the same outline as
  // the glass so the seal follows the door through the full opening arc.
  CAT.part(
    () => {
      const rim = (depth: number) =>
        window.map((p) => {
          const v = DOOR_SKIN.point(p, door.side);
          v.z -= door.side * depth;
          return v;
        });
      return loft([rim(0.001), rim(0.047)], { caps: false });
    },
    ["doors", "cabin"],
    {
      id: "parts.door-motion.glazing-reveal",
      instance: door.key,
      parent,
      color: "#292B2F",
      solidMaterial: () => windowTrim,
    },
  );
  CAT.part(
    () =>
      sweepGeo(
        [
          [0.978, -0.105],
          [1.056, -0.067],
          [1.23, -0.035],
          [1.428, -0.008],
          [1.61, -0.005],
          [1.693, -0.04],
        ].map(([x, y]) => doorHardwarePoint(x, y, door.side, 0.052)),
        (t) => [0.038 * Math.sin(Math.PI * t) ** 0.44 + 0.002, 0.012],
        [0, 1, 0],
        0.35,
        32,
        10,
      ),
    ["doors", "cabin"],
    { id: "parts.door-motion.padded-insert", instance: door.key, parent, color: "#89847E" },
  );

  CAT.part(
    () =>
      DOOR_SKIN.patch(
        door.outline.map((p) => p.clone().lerp(new Vector2(1.32, 0.12), 0.032)),
        [window],
        door.side,
      ).translate(0, 0, -door.side * 0.047),
    ["doors", "cabin"],
    {
      id: "parts.door-motion.cabin-door-lining",
      instance: [door.key],
      parent,
      name: "Cabin door lining",
      fairing: true,
      color: "#4F5052",
      solidMaterial: () => innerFinish,
      note: "Interior finish around the window and handle assembly. The upper latch pull cable and lower linkage run inside the door (POH 7-33, AMM 52-10 Fig 52-10-3). Trim profile and offsets approximate.",
    },
  );
}
