import { CanvasTexture, PlaneGeometry, SRGBColorSpace } from "three";
import { cyl, loft, mergeGeos } from "@/lib/geometry";
import { V } from "@/lib/math";

/** The narrow index points at the legend. The wider end is the finger grip. */
export function selectorHandle() {
  return loft(
    [
      [0.031, 0.001, 0.001],
      [0.024, 0.003, 0.005],
      [0.02, 0.007, 0.007],
      [0.011, 0.01, 0.008],
      [-0.012, 0.012, 0.008],
      [-0.029, 0.015, 0.006],
      [-0.031, 0.014, 0.004],
    ].map(([x, w, h]) => [
      V(x, 0, -w),
      V(x, h, -w * 0.78),
      V(x, h, w * 0.78),
      V(x, 0, w),
      V(x, -0.005, w * 0.88),
      V(x, -0.005, -w * 0.88),
    ]),
  );
}

export function selectorCatch() {
  return mergeGeos([
    cyl(0.002, 0.006).translate(0.011, 0.009, 0),
    cyl(0.0072, 0.0032).translate(0.011, 0.013, 0),
    cyl(0.0025, 0.0015).translate(0, 0.0085, 0),
  ]);
}

/** AMM 28-20-00 Fig. 1, three-port body and the operating head below the shaft. */
export function selectorValve() {
  return mergeGeos([
    cyl(0.024, 0.044),
    cyl(0.031, 0.005).translate(0, -0.018, 0),
    cyl(0.029, 0.006).translate(0, 0.017, 0),
    cyl(0.013, 0.014).translate(0, 0.027, 0),
    ...[-1, 1].map((side) => cyl(0.011, 0.017, "z", 6).translate(0, 0, side * 0.03)),
    cyl(0.011, 0.017, "x", 6).translate(0.03, -0.005, 0),
  ]);
}

/** Looking forward from either seat, LEFT lies forward/port and OFF aft/starboard. */
export const selectorPlate = () => new PlaneGeometry(0.115, 0.128).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
export function paintSelectorPlate() {
  const c = document.createElement("canvas");
  c.width = 460;
  c.height = 512;
  const g = c.getContext("2d")!;
  const grain = g.createLinearGradient(0, 0, c.width, 32);
  grain.addColorStop(0, "#9CA4A5");
  grain.addColorStop(0.48, "#BBC2C0");
  grain.addColorStop(1, "#989F9F");
  g.fillStyle = grain;
  g.fillRect(0, 0, c.width, c.height);
  for (let x = 0; x < c.width; x += 3) {
    g.fillStyle = x % 2 ? "rgba(70,80,80,.055)" : "rgba(255,255,255,.12)";
    g.fillRect(x, 0, 1, c.height);
  }
  g.fillStyle = "#242A29";
  g.textAlign = "center";
  g.font = "600 23px sans-serif";
  const title = "Fuel Selector";
  for (let i = 0; i < title.length; i++) {
    const a = (i - (title.length - 1) / 2) * 0.099;
    g.save();
    g.translate(230 + 172 * Math.sin(a), 209 - 172 * Math.cos(a));
    g.rotate(a);
    g.fillText(title[i], 0, 0);
    g.restore();
  }
  for (const x of [93, 355]) {
    g.fillStyle = "#87908E";
    g.beginPath();
    g.arc(x, 359, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#343B3B";
    g.fillRect(x - 6, 357, 12, 3);
    g.fillRect(x - 1.5, 353, 3, 12);
  }
  // DA 40 AFM long-range tank placard, §7.9. Lettering lies outside the lever's sweep.
  g.font = "bold 26px sans-serif";
  for (const [label, x, y, angle] of [
    ["LEFT", 97, 142, -45],
    ["RIGHT", 363, 142, 45],
    ["OFF", 354, 394, -45],
  ] as const) {
    g.fillStyle = label === "OFF" ? "#992C2D" : "#242A29";
    g.save();
    g.translate(x, y);
    g.rotate((angle * Math.PI) / 180);
    g.fillText(label, 0, 0);
    g.restore();
  }
  g.fillStyle = "#242A29";
  g.font = "20px sans-serif";
  for (const x of [57, 403]) {
    g.fillText("25 US gal.", x, 228);
    g.fillText("94 l", x, 252);
  }
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
