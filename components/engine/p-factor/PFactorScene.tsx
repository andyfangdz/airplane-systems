"use client";

import { Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, DoubleSide, SRGBColorSpace, type Group } from "three";
import { LOAD_RADIUS, SECTION_PITCH_DEG, propellerLoading } from "@/engines/components/p-factor/model";
import { D2R, type Vec3 } from "@/lib/math";
import { ComponentStage } from "../ComponentStage";
import { installedPropeller } from "../scene/io360/propeller";

const THRUST = "#159e97";
const WIND = "#7299b1";
const RIM = "#7493a4";
const HUB: Vec3 = [0, 0, 0];
const FOV = 34;

function Label({ position, children }: { position: Vec3; children: string }) {
  const height = useThree((state) => state.size.height);
  const map = useMemo(() => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const font = "600 26px sans-serif";
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(children).width) + 24;
    canvas.height = 44;
    ctx.font = font;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#344c5b";
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 7);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(children, 12, 23);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }, [children]);
  useEffect(() => () => map.dispose(), [map]);
  // Screen-space sprites stay legible when orbiting or resizing the model.
  const unit = Math.tan((FOV * D2R) / 2) / height;
  return (
    <sprite position={position} scale={[map.image.width * unit, 44 * unit, 1]} renderOrder={2}>
      <spriteMaterial map={map} transparent depthTest={false} sizeAttenuation={false} toneMapped={false} />
    </sprite>
  );
}

/** Arrow along local +x. Unit length so the parent can scale it with thrust. */
function Arrow({ color, thin = false }: { color: string; thin?: boolean }) {
  const radius = thin ? 0.008 : 0.019;
  return (
    <group rotation={[0, 0, -Math.PI / 2]}>
      <mesh position={[0, 0.39, 0]}>
        <cylinderGeometry args={[radius, radius, 0.78, 16]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.89, 0]}>
        <coneGeometry args={[radius * 2.8, 0.22, 20]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
    </group>
  );
}

function diskPoint(angle: number, radius: number): Vec3 {
  return [0, -radius * Math.sin(angle), radius * Math.cos(angle)];
}

function RotationGuide() {
  const ticks = Array.from({ length: 72 }, (_, i) => {
    const a = (i * Math.PI) / 36;
    return [diskPoint(a, 1.05), diskPoint(a, i % 6 === 0 ? 1.01 : 1.034)];
  }).flat();
  return (
    <group>
      <mesh rotation={[0, Math.PI / 2, 0]}>
        <circleGeometry args={[1.05, 120]} />
        <meshBasicMaterial color={RIM} side={DoubleSide} transparent opacity={0.08} depthWrite={false} />
      </mesh>
      <Line
        points={Array.from({ length: 121 }, (_, i) => diskPoint((i * Math.PI) / 60, 1.05))}
        color={RIM}
        lineWidth={1.3}
      />
      <Line points={ticks} segments color={RIM} lineWidth={1} />
      {[0, Math.PI].map((start) => {
        const end = start + 0.43;
        return (
          <group key={start}>
            <Line
              points={Array.from({ length: 25 }, (_, i) => diskPoint(start - 0.43 + (i * 0.86) / 24, 1.12))}
              lineWidth={2}
              color={RIM}
            />
            <Line
              points={[diskPoint(end - 0.07, 1.095), diskPoint(end, 1.12), diskPoint(end - 0.07, 1.145)]}
              color={RIM}
              lineWidth={2}
            />
          </group>
        );
      })}
    </group>
  );
}

function Rotor({ angle, thrust, rotating }: { angle: number; thrust: number; rotating: boolean }) {
  const parts = useMemo(() => installedPropeller(1, true), []);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  const rotor = useRef<Group>(null);
  const firstArrow = useRef<Group>(null);
  const secondArrow = useRef<Group>(null);
  const phase = useRef(0);
  const loading = propellerLoading(angle, thrust);
  useFrame((_, dt) => {
    if (!rotor.current || !firstArrow.current || !secondArrow.current) return;
    if (rotating) phase.current = (phase.current + Math.min(dt, 0.1) * 0.85) % (2 * Math.PI);
    rotor.current.rotation.x = phase.current + Math.PI / 2;
    firstArrow.current.scale.x = loading.bladeThrust(phase.current) * 0.94;
    secondArrow.current.scale.x = loading.bladeThrust(phase.current + Math.PI) * 0.94;
  });
  return (
    <>
      <mesh geometry={parts.spinner}>
        <meshStandardMaterial color="#b9c8ce" metalness={0.52} roughness={0.34} />
      </mesh>
      <mesh geometry={parts.hub}>
        <meshStandardMaterial color="#525f68" metalness={0.45} roughness={0.42} />
      </mesh>
      <group ref={rotor} rotation={[Math.PI / 2, 0, 0]}>
        {[firstArrow, secondArrow].map((arrow, i) => (
          <group key={i} rotation={[i * Math.PI, 0, 0]}>
            {/* Mirror the blade section so its leading edge faces the clockwise direction of travel. */}
            <group rotation={[0, SECTION_PITCH_DEG * D2R, 0]} scale={[1, 1, -1]}>
              <mesh name="Propeller blade" geometry={parts.blade}>
                <meshStandardMaterial color="#9cafba" metalness={0.25} roughness={0.42} />
              </mesh>
              <mesh geometry={parts.tip}>
                <meshStandardMaterial color="#f8bb50" roughness={0.45} />
              </mesh>
            </group>
            <group name="Blade thrust" ref={arrow} position={[0.08, LOAD_RADIUS, 0]} visible={thrust > 0}>
              <Arrow color={THRUST} />
            </group>
          </group>
        ))}
      </group>
      <mesh rotation={[0, 0, -Math.PI / 2]} position={[-0.055, 0, 0]}>
        <cylinderGeometry args={[0.127, 0.127, 0.06, 48]} />
        <meshStandardMaterial color="#7f939e" roughness={0.4} metalness={0.55} />
      </mesh>
      <mesh rotation={[0, 0, -Math.PI / 2]} position={[-0.22, 0, 0]}>
        <cylinderGeometry args={[0.065, 0.065, 0.28, 32]} />
        <meshStandardMaterial color="#556b79" roughness={0.4} metalness={0.5} />
      </mesh>
    </>
  );
}

export default function PFactorScene({
  angle,
  thrust,
  rotating,
}: {
  angle: number;
  thrust: number;
  rotating: boolean;
}) {
  return (
    <ComponentStage
      camera={{ position: [-4, 2.1, 0], fov: FOV, near: 0.02, far: 50 }}
      target={HUB}
      minDistance={1.4}
      maxDistance={12}
    >
      <group rotation={[0, 0, angle * D2R]}>
        <RotationGuide />
        <Line
          points={[
            [-0.5, 0, 0],
            [1.35, 0, 0],
          ]}
          color={RIM}
          dashed
          dashSize={0.045}
          gapSize={0.035}
          lineWidth={1.4}
        />
        <Rotor angle={angle} thrust={thrust} rotating={rotating} />
        <Label position={[0, -0.25, -0.73]}>Rising side</Label>
        <Label position={[0, -0.25, 0.73]}>Descending side</Label>
      </group>
      {[-0.34, 0, 0.34].map((z) => (
        <group key={z} position={[0.85, -1.14, z]} rotation={[0, Math.PI, 0]} scale={[1.22, 1, 1]}>
          <Arrow color={WIND} thin />
        </group>
      ))}
    </ComponentStage>
  );
}
