"use client";

import { Line } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { CanvasTexture, Shape, SRGBColorSpace } from "three";
import { ComponentStage } from "@/components/engine/ComponentStage";
import { PYLON_X, type Pattern } from "@/maneuvers/eights-on-pylons";
import type { Vec3 } from "@/lib/math";

const OVERHEAD: Vec3 = [0, 14, 0.001];
const OBLIQUE: Vec3 = [1.6, 8.5, 11];
const TARGET: Vec3 = [0, 0, 0];
const TRACK = "#197cba";
const SIGHTLINE = "#e46922";

function surfaceOutline(points: number[][]) {
  const shape = new Shape();
  points.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
  shape.closePath();
  return shape;
}

const wing = surfaceOutline([
  [-0.54, -0.025],
  [-0.49, -0.11],
  [-0.07, -0.14],
  [0.07, -0.14],
  [0.49, -0.11],
  [0.54, -0.025],
  [0.52, 0.045],
  [0.09, 0.075],
  [-0.09, 0.075],
  [-0.52, 0.045],
]);
const tail = surfaceOutline([
  [-0.2, 0.35],
  [0, 0.22],
  [0.2, 0.35],
  [0.19, 0.39],
  [-0.19, 0.39],
]);

export function Trainer() {
  return (
    <group>
      <mesh scale={[0.084, 0.09, 0.42]}>
        <sphereGeometry args={[1, 20, 14]} />
        <meshStandardMaterial color="#fbf7e9" />
      </mesh>
      <mesh position={[0, 0.06, -0.105]} scale={[0.077, 0.067, 0.14]}>
        <sphereGeometry args={[1, 20, 12]} />
        <meshStandardMaterial color="#27465b" />
      </mesh>
      <mesh position={[0, 0, -0.34]} scale={[0.064, 0.067, 0.088]}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshStandardMaterial color="#d55a21" />
      </mesh>
      {[wing, tail].map((outline, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]}>
          <extrudeGeometry args={[outline, { depth: 0.024, bevelEnabled: false }]} />
          <meshStandardMaterial color="#f6f1df" />
        </mesh>
      ))}
      <mesh position={[0, 0.077, 0.315]} rotation={[0.36, 0, 0]} scale={[0.017, 0.12, 0.064]}>
        <sphereGeometry args={[1, 12, 8]} />
        <meshStandardMaterial color="#da6629" />
      </mesh>
    </group>
  );
}

const FIELD_COLORS = ["#a3ae7b", "#bdaf7d", "#9dab79", "#acb68a", "#c0b38a", "#95a77f"];
export function Farmland() {
  return (
    <group>
      <mesh position={[0, -0.1, 0]}>
        <boxGeometry args={[11.6, 0.18, 6.2]} />
        <meshStandardMaterial color="#82775b" />
      </mesh>
      {Array.from({ length: 18 }, (_, i) => {
        const col = i % 6,
          row = Math.floor(i / 6);
        return (
          <group key={i} position={[(col - 2.5) * 1.93, 0, (row - 1) * 2.06]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[1.9, 2.03]} />
              <meshStandardMaterial color={FIELD_COLORS[(col + row * 2) % FIELD_COLORS.length]} />
            </mesh>
            {(col + row) % 3 === 1 &&
              Array.from({ length: 9 }, (_, j) => (
                <mesh key={j} position={[(j - 4) * 0.21, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[0.045, 1.98]} />
                  <meshStandardMaterial color="#acaa7b" />
                </mesh>
              ))}
          </group>
        );
      })}
    </group>
  );
}

// Screen-sized labels stay anchored to their landmarks as the camera orbits or refits on a phone.
function MapLabel({ text, position, active = false }: { text: string; position: Vec3; active?: boolean }) {
  const height = useThree((s) => s.size.height);
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 180;
    canvas.height = 60;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = active ? "#88401b" : "#34493f";
    ctx.beginPath();
    ctx.roundRect(0, 0, 180, 60, 9);
    ctx.fill();
    ctx.font = "600 38px sans-serif";
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 90, 31);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return map;
  }, [active, text]);
  useEffect(() => () => texture.dispose(), [texture]);
  const unit = (2 * Math.tan((34 * Math.PI) / 360)) / height;
  return (
    <sprite position={position} scale={[54 * unit, 18 * unit, 1]} center={[0.5, 1]} renderOrder={2}>
      <spriteMaterial map={texture} sizeAttenuation={false} transparent depthTest={false} toneMapped={false} />
    </sprite>
  );
}

export function Pylon({ x, active, label = true }: { x: number; active: boolean; label?: boolean }) {
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, 0.11, 0]}>
        <cylinderGeometry args={[0.087, 0.09, 0.22, 18]} />
        <meshStandardMaterial color="#e2dbbb" />
      </mesh>
      <mesh position={[0, 0.245, 0]}>
        <coneGeometry args={[0.103, 0.065, 18]} />
        <meshStandardMaterial color="#435460" />
      </mesh>
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.15, 0.19, 36]} />
        <meshBasicMaterial color={active ? SIGHTLINE : "#405849"} />
      </mesh>
      {label && <MapLabel text={x < 0 ? "Pylon A" : "Pylon B"} position={[0, 0, 0.23]} active={active} />}
    </group>
  );
}

export default function PylonScene({
  pattern,
  time,
  overhead,
  windy,
}: {
  pattern: Pattern;
  time: number;
  overhead: boolean;
  windy: boolean;
}) {
  const frame = pattern.sample(time);
  const path: Vec3[] = Array.from({ length: 301 }, (_, i) => {
    const p = pattern.sample((i / 300) * pattern.duration);
    return [p.x, p.altitudeFt / 1000, p.z];
  });
  const ground: Vec3[] = path.map(([x, , z]) => [x, 0.018, z]);
  const position: Vec3 = [frame.x, frame.altitudeFt / 1000, frame.z];
  return (
    <ComponentStage
      camera={{ position: overhead ? OVERHEAD : OBLIQUE, near: 0.04, far: 150, fov: 34 }}
      target={TARGET}
      minDistance={3}
      maxDistance={42}
      frameKey={overhead ? "overhead" : "oblique"}
    >
      <Farmland />
      {[-PYLON_X, PYLON_X].map((x) => (
        <Pylon key={x} x={x} active={frame.pylonX === x} />
      ))}
      {windy && (
        <group position={[0, 0.035, 1.65]}>
          <Line
            points={[
              [0, 0, 0],
              [0, 0, 0.91],
            ]}
            color="#394e45"
            lineWidth={2}
          />
          <Line
            points={[
              [-0.14, 0, 0.68],
              [0, 0, 0.91],
              [0.14, 0, 0.68],
            ]}
            color="#394e45"
            lineWidth={2}
          />
          <MapLabel text="Wind" position={[0, 0, 0.99]} />
        </group>
      )}
      <Line points={ground} color="#435949" lineWidth={1.6} dashed dashSize={0.085} gapSize={0.075} />
      <Line points={path} color={TRACK} lineWidth={2.8} />
      {[1, 3].map((phase) => {
        const t = pattern.starts[phase] + (pattern.starts[phase + 1] - pattern.starts[phase]) * 0.67;
        const tip = pattern.sample(t),
          next = pattern.sample(t + 0.1);
        const angle = Math.atan2(next.x - tip.x, next.z - tip.z);
        return (
          <group key={phase} position={[tip.x, tip.altitudeFt / 1000, tip.z]} rotation={[0, angle, 0]}>
            <Line
              points={[
                [-0.09, 0, -0.17],
                [0, 0, 0],
                [0.09, 0, -0.17],
              ]}
              color={TRACK}
              lineWidth={2.8}
            />
          </group>
        );
      })}
      {frame.pylonX !== null && <Line points={[position, [frame.pylonX, 0, 0]]} color={SIGHTLINE} lineWidth={3.2} />}
      <group position={position} rotation={[0, frame.yaw, 0]} userData={{ cameraBounds: false }}>
        <group rotation={[0, 0, frame.roll]}>
          <Trainer />
        </group>
      </group>
    </ComponentStage>
  );
}
