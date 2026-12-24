"use client";

import { Html, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useId, useMemo, useRef, type ComponentProps, type RefObject } from "react";
import { DoubleSide, Vector3, type Group } from "three";
import { SECTION_PITCH_DEG, bladeSectionFlow, propellerLoading } from "@/engines/components/p-factor/model";
import { clamp, D2R, toVec3, type Vec3 } from "@/lib/math";
import { ComponentStage } from "../ComponentStage";
import { installedPropeller, propellerPitchStation } from "../scene/io360/propeller";

const THRUST = "#159e97";
const WIND = "#3784be";
const CHORD = "#6b767c";
const ANGLE = "#d58d16";
const RIM = "#7493a4";
const HUB: Vec3 = [0, 0, 0];
const FOV = 34;

export type PropellerView = "pilot" | "rising" | "descending";

const CAMERA_DIRECTIONS: Record<PropellerView, Vec3> = {
  pilot: [-4, 2.1, 0],
  rising: [0.28, -0.6, -1],
  descending: [0.28, 0.6, 1],
};

// Apply the same handedness and blade pitch as the installed mesh to its chord reference point.
const pitch = SECTION_PITCH_DEG * D2R;
const station = toVec3(
  new Vector3(...propellerPitchStation).multiply(new Vector3(1, 1, -1)).applyAxisAngle(new Vector3(0, 1, 0), pitch),
);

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

function InstrumentedBlade({
  parts,
  phase,
  opposite,
  angle,
  thrust,
  sideView,
  angleScale,
}: {
  parts: ReturnType<typeof installedPropeller>;
  phase: RefObject<number>;
  opposite: boolean;
  angle: number;
  thrust: number;
  sideView: boolean;
  angleScale: number;
}) {
  const wind = useRef<Group>(null);
  const force = useRef<Group>(null);
  const wedge = useRef<Group>(null);
  const name = useRef<HTMLElement>(null);
  const alpha = useRef<HTMLOutputElement>(null);
  const load = useRef<HTMLOutputElement>(null);
  const labelId = useId();
  const gl = useThree((s) => s.gl);
  const portal = useMemo(() => ({ current: gl.domElement.parentNode as HTMLElement }), [gl]);
  const loading = propellerLoading(angle, thrust);
  const offset = opposite ? Math.PI : 0;
  const narrow = useThree((s) => s.size.width < 640);
  const callout: Vec3 = sideView
    ? narrow
      ? [-0.28, 1.14, 0.22]
      : [-0.38, station[1], 0]
    : narrow
      ? [-0.12, 0.6, -0.46]
      : [-0.14, 0.72, -0.31];
  const card = useRef<HTMLDivElement>(null);
  const screen = useMemo(() => new Vector3(), []);
  const placePhoneLabel: NonNullable<ComponentProps<typeof Html>["calculatePosition"]> = (object, camera, size) => {
    screen.setFromMatrixPosition(object.matrixWorld).project(camera);
    const halfWidth = (card.current?.offsetWidth ?? 90) / 2;
    const halfHeight = (card.current?.offsetHeight ?? 48) / 2;
    // Extend the callout away from the shaft, keeping the readout inside the stage and clear of the Panel tab.
    const x = clamp(
      ((screen.x + 1) * size.width) / 2 - Math.sign(camera.position.z) * 26,
      halfWidth + 4,
      size.width - halfWidth - 4,
    );
    let y = ((1 - screen.y) * size.height) / 2;
    const mid = size.height / 2;
    if (x + halfWidth > size.width - 48 && Math.abs(y - mid) < halfHeight + 26) {
      y = mid + (y < mid ? -1 : 1) * (halfHeight + 26);
    }
    return [x, clamp(y, halfHeight + 4, size.height - halfHeight - 4)];
  };
  const previous = useRef({ azimuth: NaN, angle, thrust, angleScale });
  useFrame(() => {
    const azimuth = phase.current + offset;
    if (
      previous.current.azimuth === azimuth &&
      previous.current.angle === angle &&
      previous.current.thrust === thrust &&
      previous.current.angleScale === angleScale &&
      load.current?.textContent
    )
      return;
    previous.current = { azimuth, angle, thrust, angleScale };
    const flow = bladeSectionFlow(angle, azimuth);
    const drawnAttack = flow.attackDeg * angleScale * D2R;
    const bladeLoad = loading.bladeThrust(azimuth);
    if (wind.current) {
      wind.current.rotation.y = pitch - drawnAttack;
      wind.current.scale.z = flow.relativeSpeed;
    }
    if (force.current) force.current.scale.x = bladeLoad * 0.86;
    if (wedge.current) wedge.current.scale.x = Math.tan(drawnAttack);
    const vertical = Math.cos(azimuth);
    const bladeName =
      Math.abs(vertical) < 0.025
        ? Math.sin(azimuth) > 0
          ? "Bottom blade"
          : "Top blade"
        : vertical > 0
          ? "Descending blade"
          : "Rising blade";
    const angleText = `α ${flow.attackDeg.toFixed(1)}°`;
    const totalLoad = bladeLoad + loading.bladeThrust(azimuth + Math.PI);
    const loadText = totalLoad > 0 ? `${Math.round((100 * bladeLoad) / totalLoad)}% thrust` : "0 thrust";
    if (name.current && name.current.textContent !== bladeName) name.current.textContent = bladeName;
    if (alpha.current && alpha.current.textContent !== angleText) alpha.current.textContent = angleText;
    if (load.current && load.current.textContent !== loadText) load.current.textContent = loadText;
  });
  return (
    <group rotation={[offset, 0, 0]}>
      <group rotation={[0, pitch, 0]} scale={[1, 1, -1]}>
        <mesh name="Propeller blade" geometry={parts.blade}>
          <meshStandardMaterial color="#9cafba" metalness={0.25} roughness={0.42} />
        </mesh>
        <mesh geometry={parts.tip}>
          <meshStandardMaterial color="#f8bb50" roughness={0.45} />
        </mesh>
      </group>
      <group position={station} name="Blade measurement station">
        <group rotation-y={pitch}>
          <Line
            name="Blade chord"
            points={[
              [0, 0, -0.12],
              [0, 0, 0.78],
            ]}
            color={CHORD}
            lineWidth={1.8}
            dashed
            dashSize={0.025}
            gapSize={0.014}
          />
          {/* At the chord, tan(α) gives the separation of the wind ray in this station's x–z plane. */}
          <group ref={wedge} name="Blade angle of attack">
            <mesh>
              <bufferGeometry>
                <bufferAttribute
                  attach="attributes-position"
                  args={[new Float32Array([0, 0, 0, 0, 0, 0.62, -0.62, 0, 0.62]), 3]}
                />
              </bufferGeometry>
              <meshBasicMaterial color={ANGLE} side={DoubleSide} transparent opacity={0.65} depthWrite={false} />
            </mesh>
            <Line
              points={[
                [0, 0, 0.62],
                [-0.62, 0, 0.62],
              ]}
              color={ANGLE}
              lineWidth={3}
            />
          </group>
        </group>
        <group name="Blade relative wind" ref={wind}>
          <group position-z={0.69} rotation-y={Math.PI / 2} scale={[0.66, 0.64, 0.64]}>
            <Arrow color={WIND} thin />
          </group>
        </group>
        <group name="Blade thrust" ref={force} visible={thrust > 0}>
          <Arrow color={THRUST} />
        </group>
        <mesh>
          <sphereGeometry args={[0.016, 16, 12]} />
          <meshBasicMaterial color={ANGLE} toneMapped={false} />
        </mesh>
      </group>
      <Line points={[station, callout]} color={RIM} lineWidth={1} />
      <Html
        calculatePosition={narrow && sideView ? placePhoneLabel : undefined}
        position={callout}
        center
        portal={portal}
        zIndexRange={[2, 1]}
        style={{ pointerEvents: "none" }}
      >
        <div ref={card} className="pf-probe" role="group" aria-labelledby={labelId} aria-live="off">
          <strong id={labelId} ref={name}>
            {opposite ? "Rising blade" : "Descending blade"}
          </strong>
          <div>
            <output aria-live="off" aria-label="Angle of attack" ref={alpha} />
            <output aria-live="off" aria-label="Blade loading" ref={load} />
          </div>
        </div>
      </Html>
    </group>
  );
}

function Rotor({
  angle,
  thrust,
  rotating,
  sideView,
  angleScale,
}: {
  angle: number;
  thrust: number;
  rotating: boolean;
  sideView: boolean;
  angleScale: number;
}) {
  const parts = useMemo(() => installedPropeller(1, true), []);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  const rotor = useRef<Group>(null);
  const pilotPhase = useRef(0);
  const phase = useRef(0);
  useFrame((_, dt) => {
    if (!sideView && rotating) pilotPhase.current = (pilotPhase.current + Math.min(dt, 0.1) * 0.85) % (2 * Math.PI);
    phase.current = sideView ? 0 : pilotPhase.current;
    if (rotor.current) rotor.current.rotation.x = phase.current + Math.PI / 2;
  }, -2);
  return (
    <>
      <mesh geometry={parts.spinner}>
        <meshStandardMaterial color="#b9c8ce" metalness={0.52} roughness={0.34} />
      </mesh>
      <mesh geometry={parts.hub}>
        <meshStandardMaterial color="#525f68" metalness={0.45} roughness={0.42} />
      </mesh>
      <group ref={rotor} rotation={[Math.PI / 2, 0, 0]}>
        {[false, true].map((opposite) => (
          <InstrumentedBlade
            key={Number(opposite)}
            parts={parts}
            opposite={opposite}
            angleScale={angleScale}
            phase={phase}
            angle={angle}
            thrust={thrust}
            sideView={sideView}
          />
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
  view,
  angleScale,
}: {
  angle: number;
  thrust: number;
  rotating: boolean;
  view: PropellerView;
  angleScale: number;
}) {
  return (
    <ComponentStage
      camera={{ position: [-4, 2.1, 0], fov: FOV, near: 0.02, far: 50 }}
      target={HUB}
      fitDirection={CAMERA_DIRECTIONS[view]}
      frameKey={view}
      minDistance={1.4}
      maxDistance={12}
    >
      <group rotation={[0, 0, angle * D2R]}>
        {view === "pilot" && <RotationGuide />}
        <Rotor angle={angle} thrust={thrust} angleScale={angleScale} rotating={rotating} sideView={view !== "pilot"} />
      </group>
    </ComponentStage>
  );
}
