/** What the finished cabin covers: closed footwells and rear wall, and the systems behind trim. Shapes are illustrative. */
import { cabinFootwell, concealBehindTrim } from "@/lib/cabin-trim";
import { FUSE, FW, PANEL_X } from "../geometry";
import { CAT } from "./catalogue";

CAT.part(
  () => cabinFootwell(FUSE, { panel: PANEL_X, front: FW - 0.045, floor: -0.56, under: -0.255, top: 0.15 }),
  ["cabin", "airframe"],
  {
    id: "parts.cabin-trim.footwell-trim",
    name: "Crew footwell trim",
    color: "#484C50",
    fairing: true,
    note: "Lining below the instrument panel and ahead of the pedals covers the forward systems runs. Profiles and clearance are illustrative.",
  },
);

concealBehindTrim(CAT, [
  "Brake line (R)",
  "Brake line (L)",
  "Stall-warning hose",
  "Rear main bulkhead",
  "Front main bulkhead",
  "Electric fuel pump",
  "Floor / defrost distributor valve",
]);
