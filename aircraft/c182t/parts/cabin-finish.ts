/** What the finished cabin covers: closed footwells and rear wall, and the systems behind trim. Shapes are illustrative. */
import { cabinFootwell, concealBehindTrim } from "@/lib/cabin-trim";
import { FUSE, X, Y } from "../geometry";
import { CAT } from "./catalogue";

CAT.part(
  () => cabinFootwell(FUSE, { panel: X(16.2), front: X(2.2), floor: Y(29.5), under: Y(41.7), top: Y(58) }),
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
  "KS 271C roll servo",
  "Fuel manifold (aft door post)",
  "Engine mount stringer",
  "Cabin manifold",
  "Aileron cable pulley (lower forward cabin)",
  "Steering bungee spring",
  "Tailcone stringer",
]);
