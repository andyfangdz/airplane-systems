"use client";
import { Html } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";
import { useBuiltParts } from "@/lib/build";
import { solidFinish, specGeo, type Catalogue, type PartSpec, type ShellSpec } from "@/lib/catalogue";
import {
  cabinSkinMat,
  dimSolidMat,
  finishMat,
  ghostMat,
  mats,
  plateMat,
  seeMat,
  shellMat,
  skinMat,
  solidMat,
} from "@/lib/materials";
import { geoCentreZ, SPOT_COLOR, spotsAt, spotsPart } from "@/lib/spot";
import { palette, sysColor, type SysId } from "@/lib/systems";
import { studyMaterial } from "@/lib/scene/study-materials";
import { useAircraftHover, useNarrowLayout, useView } from "@/lib/view";
import { usePartAnimation } from "./PartAnimations";

/** What the hover tooltip needs to know about a mesh. */
export interface PickInfo {
  name: string;
  note: string;
  color: string;
  sys: SysId[];
  shell?: boolean;
}

// geometry is built once per spec and kept, so switching airplanes back and forth is cheap
export { specGeo };

/** Release animation-owned geometry while retaining the reusable catalogue geometry. */
export function releasePartGeometry(mesh: THREE.Mesh, cached: THREE.BufferGeometry) {
  if (mesh.geometry === cached) return;
  mesh.geometry.dispose();
  mesh.geometry = cached;
}

export function Pin({
  at,
  label,
  color,
  offset = 10,
}: {
  at: THREE.Vector3;
  label: string;
  color: string;
  offset?: number;
}) {
  // A fixed portal target: drei re-runs its mount effect (re-creating its React root on the same element) when its
  // default target changes after the first render, and the old root's deferred unmount then empties the label.
  const gl = useThree((s) => s.gl);
  const portal = useMemo(() => ({ current: gl.domElement.parentNode as HTMLElement }), [gl]);
  return (
    <Html position={at} portal={portal} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
      <div
        className={offset < 0 ? "pin below" : "pin"}
        style={{ "--c": color, "--lead": `${Math.abs(offset)}px` } as React.CSSProperties}
      >
        {label}
      </div>
    </Html>
  );
}

const centerOf = (g: THREE.BufferGeometry) => {
  if (!g.boundingSphere) g.computeBoundingSphere();
  return g.boundingSphere!.center.clone();
};

export function Part({ spec, cat }: { spec: PartSpec; cat: Catalogue }) {
  const geo = specGeo(spec);
  const ref = useRef<THREE.Mesh>(null!);
  const sys = useView((x) => x.sys);
  const xray = useView((x) => x.xray);
  const focus = useView((x) => x.focus);
  const selected = useAircraftHover((x) => !!spec.name && x.selected?.name === spec.name);
  const labels = useView((x) => x.labels);
  const theme = useView((x) => x.theme);
  const cf = useView((x) => x.ctrlFocus);
  const spot = useView((x) => x.spot);
  const narrow = useNarrowLayout();

  const color = (!xray && solidFinish(spec)) || spec.color || sysColor(spec.sys[0], theme);
  // a walk-around spot highlights its parts and dims every other part, the shown system's included (X-ray still shows it)
  const spotted = spotsPart(spot, spec, geo, cat);
  const all = sys === "overview" && !spot;
  // Flight-controls channel focus: parts outside the chosen channel fade out
  const chanDim = sys === "controls" && cf !== "all" && !spec.chan?.includes(cf);
  const act = spotted || (!spot && (all || spec.sys.includes(sys)) && !chanDim);
  const focused = (!!focus && focus === spec.name) || selected || spotted;
  // fairings (wheel pants) ghost in X-ray like the skin, so what they cover stays visible
  const ghost = !!spec.fairing && xray && !focused && act;
  const solid = !xray && spec.solidMaterial ? spec.solidMaterial() : mats(color).on;
  const material = spotted
    ? mats(SPOT_COLOR).hi
    : focused
      ? mats(color).hi
      : spec.plate
        ? act
          ? plateMat.on
          : plateMat.dim
        : ghost
          ? all
            ? shellMat
            : ghostMat(sysColor(spec.sys[0], theme))
          : !xray && spot
            ? dimSolidMat(solid)
            : !xray
              ? solid
              : act
                ? all
                  ? mats(color).on
                  : studyMaterial(color, theme)
                : mats(color).dim;
  // a ghosted fairing picks like the skin, so the wheel or brake seen through it gets the tooltip
  const pick: PickInfo | undefined = spec.name
    ? { name: spec.name, note: spec.note ?? "", color, sys: spec.sys, shell: ghost || undefined }
    : undefined;
  const showPin = labels && !all && !chanDim && cat.isPinned(spec, sys, narrow);
  const appearance = { material, active: act, focused, ghost };

  useEffect(() => {
    if (!spec.dynamicGeo) return;
    const mesh = ref.current;
    return () => releasePartGeometry(mesh, geo);
  }, [geo, spec.dynamicGeo]);

  // Static appearance changes commit with React; only live animation and temporary build glow enter the scene loop.
  usePartAnimation(ref, spec, appearance, color);

  return (
    <mesh
      ref={ref}
      geometry={geo}
      material={material}
      visible={!spec.concealed || xray || focused}
      renderOrder={ghost ? 2 : 0}
      position={spec.pos}
      rotation={spec.rot}
      scale={spec.scale}
      userData={{ pick, cameraBounds: true }}
    >
      {showPin && spec.name && (
        <Pin at={centerOf(geo)} label={spec.name} color={sysColor(sys, theme)} offset={spec.pinOffset} />
      )}
    </mesh>
  );
}

/** All parts riding on one moving group (or the fixed airframe when parent is omitted); during a progressive build, those
 * built so far. */
export function Parts({ cat, parent }: { cat: Catalogue; parent?: string }) {
  const built = useBuiltParts(cat);
  const visible = useSyncExternalStore(cat.subscribeVisibility, cat.visibleSnapshot, cat.visibleSnapshot);
  return (
    <>{cat.partsFor(parent, visible).map((p) => (!built || built.has(p)) && <Part key={p.id} spec={p} cat={cat} />)}</>
  );
}

/** Airframe skin: x-ray ghost, painted skin or plain white. */
export function Shell({ spec }: { spec: ShellSpec }) {
  const geo = specGeo(spec);
  const xray = useView((x) => x.xray);
  const theme = useView((x) => x.theme);
  const spotted = useView((x) => spotsAt(x.spot, spec.name, geoCentreZ(geo), spec.id));
  const selected = useAircraftHover((x) => !!spec.name && x.selected?.name === spec.name);
  const spotOn = useView((x) => !!x.spot);
  const solid =
    !xray && spec.skin
      ? (spec.cabin ? cabinSkinMat : skinMat)(spec.skin)
      : spec.finish
        ? finishMat[spec.finish]
        : solidMat;
  const frameColor = palette(theme).frame;
  const material = xray
    ? spotted
      ? seeMat(SPOT_COLOR)
      : selected
        ? seeMat(frameColor)
        : shellMat
    : spotOn
      ? spotted
        ? mats(SPOT_COLOR).hi
        : selected
          ? mats(frameColor).hi
          : dimSolidMat(solid)
      : selected
        ? mats(frameColor).hi
        : solid;
  const pick: PickInfo | undefined = spec.name
    ? { name: spec.name, note: spec.note, color: frameColor, sys: ["airframe"], shell: true }
    : undefined;
  return <mesh geometry={geo} material={material} renderOrder={xray ? 2 : 0} userData={{ pick, cameraBounds: true }} />;
}

export const Shells = ({ cat }: { cat: Catalogue }) => (
  <>
    {cat.shells.map((s) => (
      <Shell key={s.id} spec={s} />
    ))}
  </>
);
