// A geometry-only substitute for DOM pins, hover state and WebGL materials during assembly.
export { specGeo } from "@/lib/catalogue";
import { specGeo } from "@/lib/catalogue";
export function Part({ spec }) {
  return (
    <mesh geometry={specGeo(spec)} position={spec.pos} rotation={spec.rot} scale={spec.scale} userData={{ spec }} />
  );
}
export function Parts({ cat, parent }) {
  // Include both equipment variants. The native visibility flags distinguish
  // normally fitted parts from their alternatives without duplicating the model.
  const mounted = new Set(cat.partsFor(parent));
  const specs = cat.parts.filter((p) => (p.parent ?? "") === (parent ?? "") && (p.fitted || mounted.has(p)));
  return specs.map((spec) => <Part key={spec.id} spec={spec} />);
}
export const Shell = Part;
export function Shells({ cat }) {
  return cat.shells.map((spec) => <Shell key={spec.id} spec={spec} />);
}
export function Pin() {
  return null;
}

// Retain the authored physical placement and picking description only. The two
// displays get a native study texture at runtime, never the browser canvas.
export function Screens({ screens }) {
  return screens
    .filter((s) => s.key === "pfd" || s.key === "mfd")
    .map((s) => (
      <mesh
        key={s.key}
        position={s.pos}
        rotation={s.rot ?? [0, -Math.PI / 2, 0]}
        userData={{ pick: { screen: s.key, name: s.name, note: s.note, sys: s.sys, color: "#11151a" } }}
      >
        <planeGeometry args={s.size} />
      </mesh>
    ));
}
