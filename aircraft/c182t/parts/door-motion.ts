import { FOOTWELL_FS, cessnaLiningOutline, finishCessnaPosts } from "../../cessna/cabin-trim";
import { registerCabinTrim } from "@/lib/cabin-trim";
/** Cabin/baggage door mechanisms; outlines from this aircraft's airframe, illustrative travel. */
import { attachDoorParts, doorHardwareMotion, registerDoorPanels } from "@/lib/doors";
import { DOORS, DOOR_SKIN, FUSE, WIN, X, Y, doorPaint, paintSkin } from "../geometry";
import { useC182 } from "../store";
import { CAT } from "./catalogue";
export const DOOR_POSE: Record<string, number> = { L: 0, R: 0, bag: 0, windowL: 0, windowR: 0 };
export const doorTarget = (key: string) =>
  Number(
    useC182.getState().s.cabin[
      key === "L"
        ? "doorL"
        : key === "R"
          ? "doorR"
          : key === "windowL"
            ? "windowL"
            : key === "windowR"
              ? "windowR"
              : "bag"
    ],
  );
registerDoorPanels(CAT, DOORS, DOOR_SKIN, ["cabin"], doorPaint, paintSkin);
const handles = attachDoorParts(CAT, "Cabin door handle", ["R", "L"]);
doorHardwareMotion(handles, (i) => !!doorTarget(i ? "L" : "R"), "y", 0.65);
attachDoorParts(CAT, "Openable door window", ["windowR", "windowL"]);
attachDoorParts(CAT, "Baggage door", ["bag"]);

registerCabinTrim(CAT, FUSE, DOOR_SKIN, {
  aft: X(115),
  front: X(FOOTWELL_FS),
  floor: Y(29.5),
  doors: DOORS,
  liningOutline: cessnaLiningOutline(DOOR_SKIN, WIN.rearRoof, WIN.windSide, X, Y),
  windows: [-1, 1].flatMap((side) =>
    [WIN.rearSide, WIN.rearWrap].map((window) => ({
      side,
      outline: DOOR_SKIN.outline(window.map(([fs, h]) => [X(fs), Y(h)])),
    })),
  ),
  note: "Cabin floor and fixed interior trim cover the underfloor and door-post systems (POH Fig 7-1, cabin description). Door and rear-window apertures remain clear; trim ghosts in X-ray.",
});

finishCessnaPosts(CAT, FUSE, X, Y);
