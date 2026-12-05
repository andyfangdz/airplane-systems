/** Thin physical inspection patches preserve precise walk-around highlights. */
import { DoubleSide, MeshStandardMaterial, PlaneGeometry } from "three";
import { skinMat } from "@/lib/materials";
import { faceLegend } from "../placards";
import { useView } from "@/lib/view";
import { sided } from "@/lib/geometry";
import { toVec3, type Vec3 } from "@/lib/math";
import { oilDoor, oilDoorFrame, oilDoorHardware, oilDoorPoint } from "../cowling-geometry";
import { FW, WJ, AIL, cyl, fRing, fs, loft, wingSec } from "../geometry";
import { part, sim } from "./catalogue";
const only =
  (name: string, side = 0) =>
  (m: { visible: boolean }) => {
    const spot = useView.getState().spot;
    m.visible = !!spot?.names.includes(name) && (!side || !spot.side || spot.side === side);
  };
for (const side of [-1, 1])
  part(
    () =>
      loft(
        sided(
          [WJ, 1.6, 2.6, 3.4, 4.4, AIL.z1].map((z) => wingSec(side * z, 0, 0.085, 0.997)),
          side,
        ),
      ),
    ["airframe"],
    {
      id: "parts.walk-inspection.wing-leading-edge.001",
      instance: [side],
      name: "Wing leading edge",
      ext: true,
      fairing: true,
      anim: only("Wing leading edge", side),
      pos: [0, 0, 0],
      note: "Narrow leading-edge inspection region for cleanliness and damage, separate from the whole-wing surface check (AFM 4A-7/4A-8).",
    },
  );
part(() => loft([FW, FW + 0.12, fs(0.9), fs(0.6), fs(0.46)].map((x) => fRing(x))), ["airframe", "engine"], {
  id: "parts.walk-inspection.cowling-inspection-region.002",
  name: "Cowling inspection region",
  ext: true,
  anim: only("Cowling inspection region"),
  note: "Cowling inspection surface, separate from the fuselage/cabin skin (AFM 4A-9/4A-10).",
  fairing: true,
});
// Dipstick location is schematic inside the upper engine cowl; the AFM/AMM establishes the filler and access door.
const filler: Vec3 = [fs(1.17), 0.1, -0.16];
part(() => cyl(0.015, 0.14), ["engine"], {
  id: "parts.walk-inspection.oil-dipstick-filler.003",
  name: "Oil dipstick / filler",
  pos: filler,
  note: "Oil filler neck and dipstick through the cowling access door: check 4–8 qt, IFR minimum 6 qt (AFM 2-5,4A-9; Lycoming IPC 72-50 pp 32–33). Neck station schematic.",
  pin: true,
});
part(() => cyl(0.019, 0.012, "y", 12), ["engine"], {
  id: "parts.walk-inspection.dipstick-cap",
  name: "Dipstick cap",
  color: "#D6AE3C",
  pos: [filler[0], filler[1] + 0.071, filler[2]],
});
const oilCenter = oilDoorPoint(0, 0);
const oilHinge = oilDoorPoint(-0.066, 0);
const oilAxis = oilDoorPoint(-0.066, 0.012).sub(oilDoorPoint(-0.066, -0.012)).normalize();
const swingOilDoor: import("@/lib/catalogue").PartAnim = (mesh) => {
  const open = sim().s.doors.oilOpen || useView.getState().spot?.names.includes("Oil dipstick / filler");
  mesh.quaternion.setFromAxisAngle(oilAxis, open ? 1.85 : 0);
  mesh.position.copy(oilCenter).sub(oilHinge).applyQuaternion(mesh.quaternion).add(oilHinge);
};
const oilDoorFinish = new MeshStandardMaterial({ color: "#DADDDD", side: DoubleSide, roughness: 0.5 });
part(oilDoor, ["engine", "airframe"], {
  id: "parts.walk-inspection.oil-access-door.004",
  name: "Oil-access door",
  pos: toVec3(oilCenter),
  anim: swingOilDoor,
  color: "#DADDDD",
  solidMaterial: () => oilDoorFinish,
  ext: true,
  note: "Hinged upper-cowling panel with a quick-release stud over the filler and dipstick (AMM 71-10-00, Fig. 1; AFM 4A-9).",
});
part(oilDoorHardware, ["engine", "airframe"], {
  id: "parts.walk-inspection.oil-door-hardware",
  name: "Oil door quick-release stud",
  pos: toVec3(oilCenter),
  anim: swingOilDoor,
  ext: true,
  color: "#727779",
});

part(oilDoorFrame, ["engine", "airframe"], {
  id: "parts.walk-inspection.oil-door-frame",
  name: "Oil access rim and hinge",
  ext: true,
  color: "#777D80",
});
const oilPlacard = faceLegend(
  ["OIL", "SAE 15W50", "VFR Min./Max.  4/8 qts", "IFR Min./Max.  6/8 qts"],
  "#222323",
  "#FAFAF4",
);
part(
  () => {
    const panel = new PlaneGeometry(0.085, 0.052, 8, 6).rotateX(Math.PI / 2);
    const p = panel.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const point = oilDoorPoint(p.getX(i), p.getZ(i)).sub(oilCenter);
      p.setXYZ(i, point.x, point.y - 0.0013, point.z);
    }
    panel.computeVertexNormals();
    return panel;
  },
  ["engine", "airframe"],
  {
    id: "parts.walk-inspection.oil-door-placard",
    name: "Oil quantity placard",
    ext: true,
    pos: toVec3(oilCenter),
    color: "#262626",
    anim: swingOilDoor,
    solidMaterial: () => skinMat(oilPlacard),
  },
);
