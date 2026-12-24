/** What the finished cabin covers: closed footwells and rear wall, and the systems behind trim. Shapes are illustrative. */
import { cabinFootwell, concealBehindTrim } from "@/lib/cabin-trim";
import { FUSE, FW, PANEL_X } from "../geometry";
import { CABIN } from "../placement";
import { CAT } from "./catalogue";

CAT.part(
  () =>
    cabinFootwell(FUSE, { panel: PANEL_X, front: FW - 0.045, floor: CABIN.floor, under: -0.255, top: 0.2, gap: 0.142 }),
  ["cabin", "airframe"],
  {
    id: "parts.cabin-trim.footwell-trim",
    name: "Crew footwell trim",
    color: "#484C50",
    fairing: true,
    note: "Lining below the instrument panel and ahead of the pedals covers the forward systems runs. Profiles and clearance are illustrative.",
  },
);
CAT.part(() => FUSE.slab(-0.757, -0.6, 0.45, 0.93, 0.008), ["cabin", "airframe"], {
  id: "parts.cabin-trim.rear-wall-trim",
  name: "Rear cabin wall trim",
  color: "#8C8880",
  fairing: true,
  note: "Closes the cabin behind the baggage compartment and hat rack. Outline illustrative.",
});

concealBehindTrim(CAT, [
  "parts.structure.part.004",
  "parts.structure.part.005",
  "parts.structure.part.006",
  "Main spar carry-through",
  "Elevator torque tube",
]);
// The live panel picture (../displays.ts) already draws these. Their markers show in X-ray, at schematic positions.
concealBehindTrim(CAT, [
  "GEAR DOWN light (green)",
  "GEAR UNSAFE light (red)",
  "LOW VACUUM light (red)",
  "HIGH VACUUM light (red)",
  "Vacuum light test switch",
  "Overvoltage warning lamp",
  "Instrument panel shock mount",
  "Left radio cooling tube",
  "Right radio cooling tube",
  "Master switch",
  "Magneto / starter switch",
  "Switch-breakers (lower left panel)",
  "FUEL PUMP switch-breaker",
  "PITOT HEAT switch-breaker",
  "BEACON switch-breaker",
  "NAV LTS switch-breaker",
  "LDG LT switch-breaker",
]);
