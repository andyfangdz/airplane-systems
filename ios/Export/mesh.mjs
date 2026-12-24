import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Box3, Matrix4, Vector3, Quaternion, Color } from "three";

// One indexed Metal buffer per model. Positions are in assembled coordinates, normals in signed bytes.
// The fourth byte is reserved. The final two words store a part index and normalized paint UVs.
export async function writeMesh(directory, id, rows, { walk = [], standardWalk = [], groundY, faces } = {}) {
  let vertexCount = 0,
    indexCount = 0;
  for (const { mesh } of rows) {
    const g = mesh.geometry;
    vertexCount += g.attributes.position.count;
    indexCount += g.index?.count ?? g.attributes.position.count;
  }
  const vertices = Buffer.alloc(vertexCount * 24),
    indices = new Uint32Array(indexCount);
  const morph = id === "c5-diego-garcia" ? new Float32Array(vertexCount * 3) : null;
  let vertex = 0,
    index = 0;
  const parts = rows.map(({ mesh, metadata, base, motion, sheet }, part) => {
    const g = mesh.geometry.clone().applyMatrix4(base);
    if (!g.attributes.normal) g.computeVertexNormals();
    const { position, normal } = g.attributes;
    for (let j = 0; j < (g.index?.count ?? position.count); j++) {
      const local = g.index?.getX(j) ?? j;
      if (local >= position.count) throw Error(`${id}: invalid triangle index`);
      indices[index++] = vertex + local;
    }
    const bounds = new Box3(),
      p = new Vector3(),
      n = new Vector3();
    for (let j = 0; j < position.count; j++) {
      p.fromBufferAttribute(position, j);
      n.fromBufferAttribute(normal, j).normalize();
      if (!Number.isFinite(p.lengthSq() + n.lengthSq())) throw Error(`${id}: invalid vertex in ${metadata.name}`);
      bounds.expandByPoint(p);
      if (morph && g.morphAttributes.position) {
        const end = new Vector3().fromBufferAttribute(g.morphAttributes.position[0], j).applyMatrix4(base);
        end.sub(p).toArray(morph, vertex * 3);
      }
      const offset = vertex++ * 24;
      vertices.writeFloatLE(p.x, offset);
      vertices.writeFloatLE(p.y, offset + 4);
      vertices.writeFloatLE(p.z, offset + 8);
      vertices.writeInt8(Math.round(n.x * 127), offset + 12);
      vertices.writeInt8(Math.round(n.y * 127), offset + 13);
      vertices.writeInt8(Math.round(n.z * 127), offset + 14);
      vertices.writeUInt32LE(part, offset + 16);
      if (metadata.screen) {
        let u = g.attributes.uv.getX(j),
          v = 1 - g.attributes.uv.getY(j);
        const face = faces?.items.find((f) => f.key === metadata.screen);
        if (face) {
          u = (face.x + u * face.w) / faces.width;
          v = (face.y + v * face.h) / faces.height;
        }
        vertices.writeUInt16LE(Math.round(65535 * u), offset + 20);
        vertices.writeUInt16LE(Math.round(65535 * v), offset + 22);
      } else if (sheet) {
        const u = Math.min(1, Math.max(0, g.attributes.uv.getX(j)));
        const v = Math.min(1, Math.max(0, 1 - g.attributes.uv.getY(j)));
        vertices.writeUInt16LE(Math.round((65535 * u * sheet.w) / sheet.width), offset + 20);
        vertices.writeUInt16LE(Math.round((65535 * (sheet.top + v * sheet.h)) / sheet.height), offset + 22);
      }
    }
    const color = parseInt(new Color(metadata.color).getHexString(), 16);
    if (sheet) metadata.painted = true;
    const extent = bounds.getSize(p).multiplyScalar(0.5).toArray();
    return {
      ...metadata,
      face: undefined,
      color,
      center: bounds.getCenter(p).toArray(),
      extent,
      size: bounds.getSize(p).length(),
      motion,
    };
  });
  if (!parts.length || !indexCount || indexCount % 3) throw Error(id + ": empty or incomplete scene");
  console.log(id, parts.length, "meshes,", indexCount / 3, "triangles,", walk.length, "walk items");
  if (morph) await writeFile(join(directory, id + ".morph"), morph);
  await Promise.all([
    writeFile(
      join(directory, id + ".json"),
      JSON.stringify(
        { parts, walk, standardWalk: standardWalk.length ? standardWalk : undefined, groundY, faces },
        (_, v) => (typeof v === "number" ? +v.toFixed(7) : v),
      ),
    ),
    writeFile(join(directory, id + ".vertices"), vertices),
    writeFile(join(directory, id + ".indices"), indices),
  ]);
}

// The instrument faces of one cockpit share a picture. Small dials get enough
// pixels to read up close; one that spans the panel stays within a texture's width.
export function faceAtlas(rows) {
  const items = [];
  let x = 0,
    y = 0,
    shelf = 0,
    width = 0;
  for (const { metadata } of rows) {
    if (!metadata.face) continue;
    const { px, size } = metadata.face;
    const longest = Math.max(...size);
    const density = Math.min(6000, Math.max(960 / longest, 2500));
    const [w, h] = size.map((metres) => Math.round(metres * density));
    if (x && x + w > 3072) {
      x = 0;
      y += shelf + 8;
      shelf = 0;
    }
    items.push({ key: metadata.screen, x, y, w, h, px });
    width = Math.max(width, x + w);
    shelf = Math.max(shelf, h);
    x += w + 8;
  }
  return items.length ? { width, height: y + shelf, items } : undefined;
}

export function row(mesh, metadata) {
  return { mesh, metadata, base: mesh.matrixWorld.clone(), motion: {} };
}

// Relative rigid poses sampled from the actual kinematics. The native renderer interpolates
// quaternion + translation tracks; a link whose length changes also carries its scale.
export function sample(rows, key, steps, pose) {
  const p = new Vector3(),
    q = new Quaternion(),
    s = new Vector3();
  const delta = new Matrix4();
  const tracks = rows.map(() => []);
  for (let step = 1; step <= steps; step++) {
    pose(step / steps);
    rows.forEach(({ mesh, base }, i) => {
      if (!base.determinant()) return;
      delta.copy(base).invert().premultiply(mesh.matrixWorld);
      delta.decompose(p, q, s);
      if (!Number.isFinite(p.lengthSq() + q.lengthSq() + s.lengthSq())) throw Error("Invalid pose: " + key);
      tracks[i].push([...p.toArray(), ...q.normalize().toArray(), ...s.toArray()]);
    });
  }
  rows.forEach(({ motion }, i) => {
    const values = tracks[i];
    if (values.some((v) => v.some((x, k) => Math.abs(x - (k >= 6 ? 1 : 0)) > 1e-5))) motion[key] = values;
  });
  pose(0);
}
