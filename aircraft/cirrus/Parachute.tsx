"use client";
/**
 * The CAPS deployment as a scene-level overlay, shared by the SR20 and SR22T: rocket, deployment bag, canopy, slider and
 * suspension lines, and the airplane's pitch under the canopy. Each airplane passes its own canister and harness geometry
 * (`parts/caps.ts`) and getters into its store and `live` values.
 */
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { dotTex } from "@/lib/materials";
import { D2R, V, clamp, ease, lerp, type Vec3 } from "@/lib/math";
import type { ModelRefs } from "../types";

/** CAPS phases shown in the HUD: [start time s, title, detail], with the rocket and line-taut times of the airplane's harness. */
export function capsPhases(ROCKET_T: number, TAUT_T: number) {
  const CAPS_PHASES: [number, string, string][] = [
    [0, "Handle pulled", "Igniter fires the rocket"],
    [ROCKET_T, "Rocket extraction", "Deployment bag pulled up and aft; harness strips out of the skin"],
    [TAUT_T, "Lines taut", "Risers and suspension lines stretched; bag releases canopy"],
    [2, "Inflation", "Orange slider rides down the lines to meter opening; < 3 g"],
    [3.6, "Nose-low hang", "Rear riser snubbed short"],
    [8, "Snub line cut", "Tail drops to ~level"],
    [9.8, "Descent", "< 1,700 fpm, drifting with wind"],
  ];
  const capsPhase = (t: number) => [...CAPS_PHASES].reverse().find((p) => t >= p[0])!;
  return { CAPS_PHASES, capsPhase };
}

/** Airplane pitch (deg, + nose up) during a CAPS deployment. */
function capsPitch(t: number) {
  if (t < 2) return 0;
  if (t < 3) return lerp(0, 8, t - 2);
  if (t < 4.5) return lerp(8, -28, (t - 3) / 1.5);
  if (t < 8) return -28 + Math.sin((t - 4.5) * 1.6) * 2;
  if (t < 9.8) return lerp(-28, -3, ease((t - 8) / 1.8));
  return -3 + Math.sin((t - 9.8) * 1.1) * 2;
}

/**
 * How a deployment plays out in the scene: the airplane's pitch (deg, + nose up) and roll sway (rad) at t seconds, when
 * the canopy starts to inflate and how long it takes, how long the bag and rocket flame stay visible, and the canopy
 * radius (m). The CAPS defaults follow the SR20/SR22T timeline above; another installation (C182T BRS option) passes its
 * own.
 */
export interface ParachuteProfile {
  pitch: (t: number) => number;
  sway: (t: number) => number;
  inflateT: number;
  inflateDur: number;
  packGone: number;
  flameOut: number;
  /** The ground stays visible until this time. */
  groundGone: number;
  canopyR: number;
}

export const CAPS_PROFILE: ParachuteProfile = {
  pitch: capsPitch,
  sway: (t) => (t > 9.8 ? Math.sin((t - 9.8) * 0.8) * 0.04 : 0),
  inflateT: 2,
  inflateDur: 1.8,
  packGone: 2.4,
  flameOut: 1.5,
  groundGone: 1.5,
  canopyR: 5.5,
};

/** The canopy: a sphere cut off at the skirt, in this many gore facets around and rings from crown to skirt. */
const CANOPY = { gores: 32, rings: 12, skirt: Math.PI * 0.42 };

/** Seams every second facet and every third ring, along the canopy's own edges so that no seam sinks into a facet. */
export function canopySeams(R: number) {
  const { gores, rings, skirt } = CANOPY;
  const r = R + 0.02;
  const at = (gore: number, ring: number) => {
    const around = (gore / gores) * Math.PI * 2,
      down = (ring / rings) * skirt;
    return V(-Math.cos(around) * Math.sin(down) * r, Math.cos(down) * r, Math.sin(around) * Math.sin(down) * r);
  };
  const pts: THREE.Vector3[] = [];
  for (let gore = 0; gore < gores; gore += 2)
    for (let ring = 0; ring < rings; ring++) pts.push(at(gore, ring), at(gore, ring + 1));
  for (let ring = 3; ring <= rings; ring += 3)
    for (let gore = 0; gore < gores; gore++) pts.push(at(gore, ring), at(gore + 1, ring));
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/** Notify Three.js after the frame callback has rewritten suspension-line positions. */
function updateLines(geometry: THREE.BufferGeometry) {
  geometry.attributes.position.needsUpdate = true;
  geometry.computeBoundingSphere();
}

/** The airplane's CAPS canister and harness (its `parts/caps.ts`). */
export interface CapsHarness {
  CAPS_BOX: Vec3;
  HARNESS: Record<"fwdL" | "fwdR" | "aft", Vec3>;
  ROCKET_T: number;
  TAUT_T: number;
  strapOut: (t: number) => number;
  strapPeel: (s: number, out: number) => THREE.Vector3;
}

/**
 * `deployed()`: the parachute activated and the timeline running; `time()`: seconds since the handle was pulled;
 * `profile`: the installation's timeline and canopy (CAPS by default).
 */
export function Parachute({
  rootRef,
  modelRef,
  groundRef,
  caps,
  deployed,
  time,
  profile = CAPS_PROFILE,
}: ModelRefs & { caps: CapsHarness; deployed: () => boolean; time: () => number; profile?: ParachuteProfile }) {
  const { CAPS_BOX, HARNESS, ROCKET_T, TAUT_T, strapOut, strapPeel } = caps;
  const { pitch, sway, inflateT, inflateDur, packGone, flameOut, groundGone, canopyR } = profile;
  const R = canopyR;
  const canopy = useRef<THREE.Mesh>(null!);
  const pack = useRef<THREE.Mesh>(null!);
  const flame = useRef<THREE.Sprite>(null!);
  const slider = useRef<THREE.Mesh>(null!);
  const group = useRef<THREE.Group>(null!);
  const lineGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(3 * 2 * (16 + 3 + 1)), 3));
    return g;
  }, []);
  const goreGeo = useMemo(() => canopySeams(R), [R]);
  const wasOn = useRef(false);
  useEffect(
    () => () => {
      lineGeo.dispose();
      goreGeo.dispose();
    },
    [lineGeo, goreGeo],
  );
  // leaving the airplane mid-deployment: show the ground again
  useEffect(
    () => () => {
      if (groundRef.current) groundRef.current.visible = true;
    },
    [groundRef],
  );

  useFrame(() => {
    const on = deployed();
    const root = rootRef.current,
      model = modelRef.current;
    if (!root || !model) return;
    if (!on) {
      if (wasOn.current) {
        root.rotation.set(0, 0, 0);
        if (groundRef.current) groundRef.current.visible = true;
      }
      wasOn.current = false;
      group.current.visible = false;
      return;
    }
    wasOn.current = true;
    group.current.visible = true;
    const t = time();
    root.rotation.z = pitch(t) * D2R;
    root.rotation.x = sway(t);
    if (groundRef.current) groundRef.current.visible = t < groundGone;
    model.updateMatrixWorld(true);
    const can = model.localToWorld(V(...CAPS_BOX));
    const top = V(-0.3, 11.5, 0),
      mid = V(-2.4, 9.5, 0);
    const packPos =
      t < TAUT_T ? can.clone().lerp(mid, strapOut(t)) : mid.clone().lerp(top, clamp((t - TAUT_T) / 1.2, 0, 1));
    pack.current.position.copy(packPos);
    pack.current.visible = t < packGone;
    flame.current.visible = t >= ROCKET_T && t < flameOut;
    flame.current.position.copy(packPos).add(V(0.3, -0.6, 0));
    const inf = t < inflateT ? 0 : clamp(ease((t - inflateT) / inflateDur), 0, 1);
    canopy.current.visible = inf > 0.01;
    canopy.current.position.copy(packPos).add(V(0, -inf, 0));
    canopy.current.scale.set(0.15 + 0.85 * inf, 0.25 + 0.75 * inf, 0.15 + 0.85 * inf);
    /*
     * Suspension lines to the confluence, a common riser down to the harness junction, three harness legs to the airplane.
     * Topology after SR22/SR22T AMM 13773-002 Fig 95-00-1 (stage 7): the three harness legs meet at a lower junction, one
     * common riser runs up from it to the suspension-line confluence, and the canopy lines fan out above that. Illustrative:
     * the sources give no dimensions; the SR20 POH (7-94 – 7-95) gives the three attachment points and the aft snub.
     * The forward legs leave the skin where the strap is pulled out to (SR22T POH 13772-007 7-96: the forward straps tear
     * through their covering; the aft strap leaves the canister with the bag), reaching the firewall fittings when the
     * lines are taut.
     */
    const out = strapOut(t);
    const hp = [strapPeel(-1, out), strapPeel(1, out), V(...HARNESS.aft)].map((p) => model.localToWorld(p));
    const pos = lineGeo.attributes.position as THREE.BufferAttribute;
    let i = 0;
    const rimR = R * Math.sin(Math.PI * 0.42) * (0.15 + 0.85 * inf),
      rimY = canopy.current.position.y + R * Math.cos(CANOPY.skirt) * (0.25 + 0.75 * inf);
    const junction = V(canopy.current.position.x, lerp(packPos.y - 1, (hp[0].y + hp[1].y + hp[2].y) / 3 + 2, inf), 0),
      conf = junction.clone().add(V(0, 1.2 * inf, 0));
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const rp = inf > 0.01 ? V(canopy.current.position.x + Math.cos(a) * rimR, rimY, Math.sin(a) * rimR) : packPos;
      pos.setXYZ(i, rp.x, rp.y, rp.z);
      i += 1;
      pos.setXYZ(i, conf.x, conf.y, conf.z);
      i += 1;
    }
    const anchor = t < TAUT_T ? packPos : junction;
    hp.forEach((p) => {
      pos.setXYZ(i, p.x, p.y, p.z);
      i += 1;
      pos.setXYZ(i, anchor.x, anchor.y, anchor.z);
      i += 1;
    });
    // common riser
    pos.setXYZ(i, junction.x, junction.y, junction.z);
    i += 1;
    pos.setXYZ(i, conf.x, conf.y, conf.z);
    i += 1;
    if (t < ROCKET_T) for (let k = 0; k < i; k++) pos.setXYZ(k, can.x, can.y, can.z);
    updateLines(lineGeo);
    // slider rides down the suspension lines from the skirt toward the confluence
    slider.current.visible = t >= inflateT && inf > 0.01;
    if (slider.current.visible) {
      const u = clamp((t - inflateT) / (inflateDur + 0.4), 0, 1) * 0.75,
        rr = Math.max(0.15, rimR * (1 - u));
      slider.current.position.set(canopy.current.position.x, lerp(rimY, conf.y, u), 0);
      slider.current.scale.set(rr, rr, rr);
    }
  });

  return (
    <group ref={group} visible={false}>
      <mesh ref={canopy} raycast={() => {}}>
        <sphereGeometry args={[R, CANOPY.gores, CANOPY.rings, 0, Math.PI * 2, 0, CANOPY.skirt]} />
        <meshStandardMaterial color="#F2F2EE" side={THREE.DoubleSide} roughness={0.8} transparent opacity={0.95} />
        <lineSegments geometry={goreGeo}>
          <lineBasicMaterial color="#D32640" />
        </lineSegments>
      </mesh>
      <mesh ref={pack}>
        <cylinderGeometry args={[0.22, 0.22, 0.5, 12]} />
        <meshStandardMaterial color="#D32640" />
      </mesh>
      <mesh ref={slider} rotation-x={Math.PI / 2}>
        <torusGeometry args={[1, 0.06, 6, 40]} />
        <meshStandardMaterial color="#FF8A1F" />
      </mesh>
      <lineSegments geometry={lineGeo} frustumCulled={false}>
        <lineBasicMaterial color="#8A8F94" />
      </lineSegments>
      <sprite ref={flame} scale={[1.2, 1.2, 1.2]}>
        <spriteMaterial
          map={dotTex()}
          color="#FFB020"
          blending={THREE.AdditiveBlending}
          transparent
          depthWrite={false}
        />
      </sprite>
    </group>
  );
}
