import { sidePaintUV } from "@/lib/livery";
import { TAIL_PAINT_BOX, paintTail } from "../geometry";
/** Airframe shells: fuselage, spinner, wings, trailing edges, stabilizers and fin. */
import * as THREE from "three";
import {
  AIL_IN,
  AIL_OUT,
  CUFF,
  FLAP_IN,
  FLAP_OUT,
  TIP_STATIONS,
  wHinge,
  FW,
  EF,
  HZ,
  WR,
  finCut,
  finHs,
  finSec,
  fuselageGeo,
  loft,
  stabSec,
  wingSec,
} from "../geometry";
import { CRANK_Y } from "../engine-anchors";
import { shell, sided } from "./catalogue";

/* ---------- airframe shells ---------- */
shell(
  fuselageGeo,
  "Fuselage",
  "Composite monocoque with integral roll cage. Cabin runs from the firewall (FS 100) to the aft baggage bulkhead (FS 222).",
  true,
  "parts.airframe.fuselage.001",
);
shell(
  () => {
    // Spinner tip at FS 38.3 (SR20 AMM Fig 6-00-2). N800KP has a dark,
    // tapered spinner concentric with the crankshaft.
    const length = FW + (100 - 38.3) * 0.0254 - 3.74;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      pts.push(new THREE.Vector2(0.155 * (1 - t ** 1.55) ** 0.78, t * length));
    }
    const g = new THREE.LatheGeometry(pts, 32);
    g.rotateZ(-Math.PI / 2);
    g.translate(3.74, CRANK_Y, 0);
    return g;
  },
  "Spinner",
  "Covers the constant-speed propeller hub.",
  false,
  "parts.airframe.spinner.002",
).finish = "graphite";
const wingSpanSt = [WR, FLAP_IN, 1.8, 2.7, ...CUFF, FLAP_OUT, AIL_IN, 4.3, AIL_OUT, 5.2, ...TIP_STATIONS];
[1, -1].forEach((s) => {
  shell(
    () =>
      loft(
        sided(
          wingSpanSt.map((z) => wingSec(s * z, 0, wHinge(z))),
          s,
        ),
      ),
    s > 0 ? "Right wing" : "Left wing",
    "Composite torsion box: carbon spar, ribs and bonded skins. Holds a 29.3 gal integral fuel tank and the main gear.",
    false,
    "parts.airframe.shell.003",
    [s],
  );
  [
    { key: "root", stations: [WR, FLAP_IN] },
    { key: "mid", stations: [FLAP_OUT, AIL_IN] },
    { key: "tip", stations: [AIL_OUT, 5.2, ...TIP_STATIONS] },
  ].forEach(({ key, stations: st }) =>
    shell(
      () =>
        loft(
          sided(
            st.map((z) => wingSec(s * z, wHinge(z), 1)),
            s,
          ),
        ),
      "Wing trailing edge",
      "",
      false,
      "parts.airframe.wing-trailing-edge.004",
      [s, key],
    ),
  );
  shell(
    () =>
      loft(
        sided(
          [0, 0.3, 1.0, 1.7, HZ].map((z) => stabSec(s * z, 0, EF)),
          s,
        ),
      ),
    "Horizontal stabilizer",
    "Single composite structure tip to tip.",
    false,
    "parts.airframe.horizontal-stabilizer.005",
    [s],
  );
});
shell(
  () => sidePaintUV(loft(finHs.map((h) => finSec(h, 0, finCut(h)))), TAIL_PAINT_BOX),
  "Vertical stabilizer",
  "Composite, integral with the fuselage shell; swept leading edge blends into a dorsal fillet.",
  paintTail,
  "parts.airframe.vertical-stabilizer.006",
);
