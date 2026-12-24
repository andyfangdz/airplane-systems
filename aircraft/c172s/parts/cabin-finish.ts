/** What the finished cabin covers: closed footwells and rear wall, and the systems behind trim. Shapes are illustrative. */
import { cabinFootwell, concealBehindTrim } from "@/lib/cabin-trim";
import { FUSE, X, Y } from "../geometry";
import { CAT } from "./catalogue";

CAT.part(
  () => cabinFootwell(FUSE, { panel: X(16), front: X(2.2), floor: Y(29.5), under: Y(44.7), top: Y(62) }),
  ["cabin", "airframe"],
  {
    id: "parts.cabin-trim.footwell-trim",
    name: "Crew footwell trim",
    color: "#484C50",
    fairing: true,
    note: "Lining below the instrument panel and ahead of the pedals covers the forward systems runs. Profiles and clearance are illustrative.",
  },
);
CAT.part(() => FUSE.slab(X(107), Y(54.5), Y(70), 0.97, 0.008), ["cabin", "airframe"], {
  id: "parts.cabin-trim.rear-wall-trim",
  name: "Rear cabin wall trim",
  color: "#8C8880",
  fairing: true,
  note: "Trim above the baggage opening covers the frame at FS 108 and the avionics behind it. Outline illustrative.",
});

concealBehindTrim(CAT, [
  "GFC 700 roll mounting bracket",
  "GFC 700 roll servo",
  "GFC 700 roll servo clutch",
  "GFC 700 roll electrical connector",
  "Forward door-post bulkhead",
  "Main gear bulkhead",
  "Engine mount stringer",
  "Cabin manifold",
  "Aileron cable pulley (lower forward cabin)",
  "Aileron door-post pulley",
  "CABIN HT control cable",
  "CABIN AIR control cable",
  "Parking brake control cable",
  "Strut-to-fuselage fitting",
  "Heater control valve",
  "Ventilating air door",
  "Flap follow-up / control cable",
]);
