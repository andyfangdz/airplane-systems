/** Fixed cabin trim, as on the SR20. It covers the sidewalls, floor and forward footwell but not the doors' own finish. */
import { Vector2 } from "three";
import { registerCabinTrim } from "@/lib/cabin-trim";
import type { StudyDoor } from "@/lib/doors";
import { fuselageOpenings } from "@/lib/fuselage-openings";
import { mergeGeos } from "@/lib/geometry";
import { DOOR_CUT, FUSE, WIN, box, onSkin, sectionSlab } from "../geometry";
import { CAT } from "./catalogue";

const SKIN = fuselageOpenings(FUSE);
const doors = [-1, 1].map(
  (side) =>
    ({
      key: side < 0 ? "L" : "R",
      name: side < 0 ? "Left cabin door" : "Right cabin door",
      side,
      outline: DOOR_CUT(side).map((p) => SKIN.parameter(p)),
    }) as StudyDoor,
);
const toeBoard = 2.515,
  floor = -0.51,
  underside = -0.257;
// Up to the windshield's lower side edge, from its forward corner back to the roof lining.
// The lining is inset, so it stands 35 mm higher to cover the skin below the glass.
const sill = Array.from({ length: 11 }, (_, i) => {
  const x = 2.45 - 0.04 * i;
  return SKIN.parameter(onSkin(x, 0.155 + ((x - 1.93) * 0.12) / 0.52, 1, 1));
});
registerCabinTrim(CAT, FUSE, SKIN, {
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
  doors,
  windows: [-1, 1].map((side) => ({ side, outline: SKIN.outline(WIN.rear) })),
  note: "Fixed cabin trim and floor cover the systems installation beneath the seats and behind the sidewalls (POH 7-26–31).",
});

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
    id: "parts.cabin-trim.footwell-trim",
    name: "Crew footwell trim",
    color: "#484C50",
    fairing: true,
    note: "The lower panel, console and firewall trim enclose the forward systems runs, with the crew floor outlets in the kick plates (POH 7-64–65). Profiles and clearance are illustrative.",
  },
);
