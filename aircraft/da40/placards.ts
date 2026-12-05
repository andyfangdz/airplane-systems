import { CanvasTexture, SRGBColorSpace } from "three";

/** Printed legends on solid-mode cockpit and inspection hardware. */
export const faceLegend = (lines: string[], background: string | null, ink: string) => () => {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 512, 256);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = ink;
  const lineHeight = 224 / lines.length;
  ctx.font = `bold ${Math.min(120, lineHeight * 0.84)}px sans-serif`;
  lines.forEach((line, i) => ctx.fillText(line, 256, 16 + (i + 0.5) * lineHeight, 480));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
};
