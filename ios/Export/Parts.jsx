// A geometry-only substitute for DOM pins, hover state and WebGL materials during assembly.
export { specGeo } from "@/lib/catalogue";
import { specGeo } from "@/lib/catalogue";
export function Part({ spec }) {
  return (
    <mesh geometry={specGeo(spec)} position={spec.pos} rotation={spec.rot} scale={spec.scale} userData={{ spec }} />
  );
}
export function Parts({ cat, parent }) {
  return cat.partsFor(parent).map((spec) => <Part key={spec.id} spec={spec} />);
}
export const Shell = Part;
export function Shells({ cat }) {
  return cat.shells.map((spec) => <Shell key={spec.id} spec={spec} />);
}
export function Pin() {
  return null;
}
