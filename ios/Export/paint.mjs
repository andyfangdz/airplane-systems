import { createCanvas, Path2D } from "@napi-rs/canvas";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Run the catalogue's own painters once, outside the mounted React scene. Combine
// the painted sheets into one texture so all the meshes can share a Metal draw call.
export async function paint(id, rows, output, SKIN_INTERIOR) {
  const sheets = new Map();
  const cache = new Map();
  let width = 0,
    height = 0;
  const previousDocument = globalThis.document,
    previousPath = globalThis.Path2D;
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  globalThis.Path2D = Path2D;
  try {
    for (const row of rows) {
      const spec = row.source;
      if (!spec) continue;
      const solid = spec.solidMaterial?.();
      // Painted doors show plain trim, not reversed livery, on their cabin side.
      if (solid?.userData?.interior) row.metadata.interior = parseInt(solid.userData.interior.slice(1), 16);
      if (spec.cabin) row.metadata.interior = parseInt(SKIN_INTERIOR.slice(1), 16);
      if (solid?.color && !solid.map) row.metadata.solid = solid.color.getHex();
      let map = solid?.map;
      if (typeof spec.skin === "function") {
        if (!cache.has(spec.skin)) cache.set(spec.skin, spec.skin());
        map = cache.get(spec.skin);
      }
      if (!map?.isCanvasTexture || !row.mesh.geometry.attributes.uv) continue;
      const image = map.image;
      if (!sheets.has(image)) {
        sheets.set(image, { top: height, w: image.width, h: image.height });
        height += image.height;
        width = Math.max(width, image.width);
      }
      row.sheet = sheets.get(image);
    }
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousPath === undefined) delete globalThis.Path2D;
    else globalThis.Path2D = previousPath;
  }
  if (!sheets.size) return;
  const canvas = createCanvas(Math.min(width, 3072), Math.min(height, 2048));
  const ctx = canvas.getContext("2d");
  ctx.scale(canvas.width / width, canvas.height / height);
  for (const [image, sheet] of sheets) {
    ctx.drawImage(image, 0, sheet.top);
    sheet.width = width;
    sheet.height = height;
  }
  await writeFile(join(output, id + ".png"), canvas.toBuffer("image/png"));
}
