import { cowlOpeningGeo, mergeGeos } from "@/lib/geometry";
import { COWL_INLETS } from "../../cowl-inlets";
import { FUSE, paintSkin } from "../geometry";
import { part, shell } from "./catalogue";
import {
  cowlFace,
  cowlFasteners,
  cowlJoint,
  inletPickup,
  inletDistributor,
  RIGHT_PICKUPS,
  upperInletDuct,
  upperInletLip,
} from "../cowling-geometry";

/* ---------- cowling inlets, exhaust ---------- */
shell(
  cowlFace,
  "Cowling nose",
  "The two upper intakes flank the spinner. The moulded lips and rubber seals connect to the engine cooling passages (AMM 71-10-00, Fig. 1).",
  paintSkin,
  "parts.cowling.cowling-nose.001",
);
COWL_INLETS.da40.slice(0, 2).forEach((inlet) => {
  const { id: inletId, z } = inlet;
  const s = Math.sign(z);
  part(() => upperInletLip(inlet), ["engine", "airframe"], {
    id: "parts.cowling.part.002",
    instance: [inletId],

    color: "#1E2A33",
    solidColor: "#F0F1EF",
    ext: true,
    pin: true,
    name: s > 0 ? "Right cowl inlet" : "Left cowl inlet",
    note:
      s > 0
        ? "Supplies cooling air for the engine, oil cooler, cabin heat exchanger, battery and alternator (AMM 71-10-00 p. 1)."
        : "Cooling-air inlet beside the spinner (AFM 4A-9: 3 air intakes … clear).",
  });
  if (s > 0) {
    part(() => inletDistributor(inlet), ["engine", "environment"], {
      id: "parts.cowling.right-inlet-adaptor",
      name: "Right inlet adaptor",
      color: "#505553",
      ext: true,
    });
    for (const pickup of RIGHT_PICKUPS) {
      const { id, name, color } = pickup;
      part(() => inletPickup(inlet, pickup), ["engine", "environment"], {
        id: "parts.cowling.right-inlet-pickup",
        instance: [id],
        name,
        color,
        ext: true,
        note: "Right-hand inlet air distribution (AMM 71-10-00 p. 1). Mouths fitted visually to the XLS Intro slide 23 photograph.",
      });
    }
  }
  part(() => upperInletDuct(inlet), ["engine", "airframe"], {
    id: "parts.cowling.part.003",
    instance: [inletId],
    color: "#0B1014",
    ext: true,
  });
});
part(
  () => {
    const { y, z, width, height, exponent } = COWL_INLETS.da40[2];
    return mergeGeos([true, false].map((lip) => cowlOpeningGeo(FUSE.frontX, y, z, width, height, exponent, lip)));
  },
  ["engine", "airframe"],
  {
    id: "parts.cowling.lower-cowl-inlet.004",
    color: "#1E2A33",
    ext: true,
    name: "Lower cowl inlet",
    note: "The bottom-centre intake supplies the fuel injector through the induction-air filter (AMM 71-10-00 p. 1 and 71-60-00).",
  },
);
for (const side of [-1, 1]) {
  part(() => cowlJoint(side), ["airframe", "engine"], {
    id: "parts.cowling.panel-joint",
    instance: [side],
    name: "Cowling panel joint",
    ext: true,
    fairing: true,
    color: "#707477",
    note: "Joint between the top and bottom GFRP cowlings (AMM 71-10-00, Fig. 1).",
  });
  part(() => cowlFasteners(side), ["airframe", "engine"], {
    id: "parts.cowling.camloc-studs",
    instance: [side],
    name: "Cowling quick-release fasteners",
    ext: true,
    fairing: true,
    color: "#989FA1",
    note: "Camloc studs secure the top cowling at the side joints and aft flange (AMM 71-10-00, Fig. 1).",
  });
}
