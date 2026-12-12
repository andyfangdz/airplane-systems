"use client";
/**
 * Named parts and part groups. Hovering any part shows its name and a note (the tooltip reads `useHover`); each group
 * can be hidden from the panel to see what is behind it.
 */
import type { ThreeEvent } from "@react-three/fiber";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type Ref,
} from "react";
import * as THREE from "three";
import { create } from "zustand";
import type { EngineSpec } from "@/engines/types";
import type { EngineSim } from "../store";
import { placeTipAtPoint, useView } from "@/lib/view";
import { usePartInspection, usePartInspectionStore } from "../PartInspector";
import { AssemblyPick, Spread } from "./Separation";
import type { V3 } from "./layout";
import { layoutFor } from "./layout";

export const GROUPS = [
  { id: "case", name: "Crankcase, sump and accessory housing" },
  { id: "cylinders", name: "Cylinders: barrels, heads, rocker covers" },
  { id: "valvetrain", name: "Camshaft and valve train" },
  { id: "rotating", name: "Crankshaft, rods and pistons" },
  { id: "ignition", name: "Magnetos, harness and spark plugs" },
  { id: "fuel", name: "Fuel injection" },
  { id: "induction", name: "Induction and exhaust" },
  { id: "oil", name: "Lubrication" },
  { id: "drives", name: "Starter, alternator and governor" },
] as const;

const FIXED_PITCH_GROUPS = GROUPS.map((group) =>
  group.id === "drives" ? { ...group, name: "Starter and alternator" } : group,
);

/** A turbocharged engine's groups: exhaust apart from induction, and the turbochargers with their controls. */
const TURBO_GROUPS = [
  { id: "case", name: "Crankcase, sump and accessory housing" },
  { id: "cylinders", name: "Cylinders: barrels, heads, rocker covers" },
  { id: "valvetrain", name: "Camshaft and valve train" },
  { id: "rotating", name: "Crankshaft, rods and pistons" },
  { id: "ignition", name: "Magnetos, harness and spark plugs" },
  { id: "fuel", name: "Fuel injection" },
  { id: "induction", name: "Induction: air boxes, intercooler ducts, throttle and intake" },
  { id: "exhaust", name: "Exhaust, crossover and tailpipes" },
  { id: "turbo", name: "Turbochargers, wastegate, controller and intercoolers" },
  { id: "oil", name: "Lubrication" },
  { id: "drives", name: "Starter, alternators and governor" },
] as const;

const INSTALLATION = { id: "installation", name: "Airframe installation and cooling baffles" } as const;

export type GroupId = typeof INSTALLATION.id | (typeof GROUPS)[number]["id"] | (typeof TURBO_GROUPS)[number]["id"];

/** The part groups an engine's panel lists: the turbo and exhaust groups only for a layout with a turbo block. */
export function groupsFor(spec: EngineSpec, L = layoutFor(spec)): readonly { id: GroupId; name: string }[] {
  if (L.turbo) return TURBO_GROUPS;
  const groups = spec.propeller.control === "fixed-pitch" ? FIXED_PITCH_GROUPS : GROUPS;
  return L.parallelValve ? [...groups, INSTALLATION] : groups;
}

export interface HoverInfo {
  name: string;
  note: string;
  x: number;
  y: number;
}
export const useHover = create<{ hover: HoverInfo | null }>(() => ({ hover: null }));

const over = (name: string, note: string) => (e: ThreeEvent<PointerEvent>) => {
  // a part turned see-through by X-ray lets the pointer reach what is inside it, unless its material says otherwise
  const m = (e.object as THREE.Mesh).material as THREE.Material;
  if (m.transparent && m.opacity < 0.5 && !m.userData.hoverWhenClear) return;
  e.stopPropagation();
  useHover.setState({ hover: { name, note, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY } });
};
const move = (e: ThreeEvent<PointerEvent>) => {
  const h = useHover.getState().hover;
  if (h) useHover.setState({ hover: { ...h, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY } });
};
const out = () => useHover.setState({ hover: null });

const canPick = (mesh: THREE.Mesh) => {
  const material = mesh.material as THREE.Material;
  return !material.transparent || material.opacity >= 0.5 || !!material.userData.hoverWhenClear;
};

/** Ancestor visibility covers animated groups such as a hidden propeller as well as an individual mesh. */
const isVisible = (mesh: THREE.Mesh | null) => {
  if (!mesh) return false;
  for (let object: THREE.Object3D | null = mesh; object; object = object.parent) {
    if (!object.visible || object.userData.cameraBounds === false) return false;
  }
  return true;
};

/**
 * The engine's own names and notes for parts the scene draws for every engine (`EngineSpec.parts`), so each cites its
 * own manual. A key matches a part's default name exactly, or with its numbers written as "#" ("Cylinder # head").
 */
const PartNotes = createContext<EngineSpec["parts"]>(undefined);
export const PartNotesProvider = PartNotes.Provider;

/** A mesh with a name and a note for the hover tooltip. */
export function P({
  name: given,
  note: givenNote = "",
  geometry,
  material,
  position,
  rotation,
  scale,
  meshRef,
  cameraSubject,
  spread,
  installationNote,
}: {
  name: string;
  note?: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  meshRef?: Ref<THREE.Mesh>;
  /** Use this part to frame its focused assembly. */
  cameraSubject?: boolean;
  spread?: V3;
  /** Functional description valid across the illustrated installations. */
  installationNote?: string;
}) {
  const assembly = useContext(AssemblyPick);
  const parts = useContext(PartNotes);
  const own = parts?.[given] ?? parts?.[given.replace(/\d+/g, "#")];
  const name = own?.name ? own.name.replace(/#/g, () => given.match(/\d+/)?.[0] ?? "#") : given,
    description = own?.note ?? (parts?.["*"] ? (installationNote ?? parts["*"].note ?? "") : givenNote);
  const note = own?.partNumber ? `${own.partNumber}. ${description}` : description;
  const mesh = useRef<THREE.Mesh>(null);
  const down = useRef<{ x: number; y: number; moved: boolean; touchId?: number } | null>(null);
  const inspection = usePartInspectionStore();
  const selected = usePartInspection((state) => state.selected === name);
  const theme = useView((state) => state.theme);
  const id = useId();
  useImperativeHandle(meshRef, () => mesh.current!, []);
  useLayoutEffect(
    () =>
      inspection
        .getState()
        .register({ id, name, note, available: () => isVisible(mesh.current), getObject: () => mesh.current }),
    [id, name, note, inspection],
  );
  const finishPick = (event: ThreeEvent<MouseEvent>) => {
    const start = down.current;
    down.current = null;
    if (assembly?.hidden || !start || start.moved || !canPick(event.object as THREE.Mesh)) return;
    if (Math.hypot(event.nativeEvent.clientX - start.x, event.nativeEvent.clientY - start.y) > 4) return;
    event.stopPropagation();
    const target = event.nativeEvent.target as { getBoundingClientRect?: () => DOMRect } | null;
    const rect = typeof target?.getBoundingClientRect === "function" ? target.getBoundingClientRect() : null;
    const clickX = rect ? event.nativeEvent.clientX - rect.left : undefined;
    const clickY = rect ? event.nativeEvent.clientY - rect.top : undefined;
    const hitMesh = mesh.current;
    if (hitMesh) hitMesh.updateWorldMatrix(true, false);
    const hitLocal = hitMesh && event.point ? hitMesh.worldToLocal(event.point.clone()) : undefined;
    const inspect = () => {
      if (isVisible(mesh.current)) {
        const state = inspection.getState();
        state.select(
          state.selected === name ? null : name,
          true,
          hitMesh && hitLocal ? { x: clickX, y: clickY, object: hitMesh, local: hitLocal } : { x: clickX, y: clickY },
        );
      }
    };
    if (assembly?.tap) assembly.tap(event.nativeEvent, inspect);
    else {
      assembly?.cancelTap();
      inspect();
    }
    out();
  };
  const part = (
    <mesh
      ref={mesh}
      userData={cameraSubject ? { cameraSubject } : undefined}
      castShadow={!!material.userData.castsEngineShadow}
      receiveShadow={!!material.userData.receivesEngineShadow}
      geometry={geometry}
      material={material}
      position={position}
      rotation={rotation}
      scale={scale}
      onPointerOver={assembly?.hidden ? undefined : over(name, note)}
      onPointerDown={(event) => {
        if (assembly?.hidden || !canPick(event.object as THREE.Mesh)) return;
        if (event.nativeEvent.isPrimary === false || event.nativeEvent.button > 0) {
          down.current = null;
          assembly?.cancelTap();
          return;
        }
        event.stopPropagation();
        down.current = {
          x: event.nativeEvent.clientX,
          y: event.nativeEvent.clientY,
          moved: false,
          touchId: event.nativeEvent.pointerType === "touch" ? event.nativeEvent.pointerId : undefined,
        };
      }}
      onPointerMove={(event) => {
        const start = down.current;
        if (assembly?.hidden) return;
        if (
          start &&
          !start.moved &&
          Math.hypot(event.nativeEvent.clientX - start.x, event.nativeEvent.clientY - start.y) > 4
        ) {
          start.moved = true;
          assembly?.cancelTap();
        }
        move(event);
      }}
      onPointerCancel={() => {
        down.current = null;
        assembly?.cancelTap();
      }}
      onPointerOut={out}
      onPointerUp={(event) => {
        // A recognized double tap can produce two touch releases without any compatibility clicks.
        if (event.nativeEvent.pointerType === "touch" && down.current?.touchId === event.nativeEvent.pointerId)
          finishPick(event);
      }}
      onClick={(event) => {
        if (down.current && down.current.touchId === undefined) finishPick(event);
      }}
    >
      {selected && (
        <lineSegments raycast={() => null} renderOrder={100} userData={{ cameraBounds: false }}>
          <edgesGeometry args={[geometry, 30]} />
          <lineBasicMaterial color={theme === "dark" ? "#63b4e6" : "#1b5e88"} depthTest={false} depthWrite={false} />
        </lineSegments>
      )}
    </mesh>
  );
  return spread ? <Spread by={spread}>{part}</Spread> : part;
}

/** A part group the panel can hide. */
export function Group({ sim, id, children }: { sim: EngineSim; id: GroupId; children: ReactNode }) {
  const hidden = sim.useUi((x) => x.view.hidden.includes(id));
  // unmounted rather than invisible, so hidden parts don't catch the pointer
  return hidden ? null : <group name={id}>{children}</group>;
}

/** The hovered or selected part's name and note: follows the pointer on hover, stays at the part's location while selected. */
export function HoverTip() {
  const h = useHover((x) => x.hover);
  const inspection = usePartInspectionStore();
  const parts = usePartInspection((state) => state.parts);
  const selectedName = usePartInspection((state) => state.selected);
  const anchor = usePartInspection((state) => state.anchor);
  const selectedPart = selectedName
    ? (parts.find((part) => part.name === selectedName && part.note) ??
      parts.find((part) => part.name === selectedName) ??
      null)
    : null;
  const hovered = h && h.name !== selectedPart?.name ? h : null;
  const pinned = !hovered ? selectedPart : null;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selectedName) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      useHover.setState({ hover: null });
      inspection.getState().select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedName, inspection]);
  useLayoutEffect(() => {
    const tip = ref.current;
    if (!tip) return;
    if (hovered) {
      const place = () => placeTipAtPoint(tip, hovered.x, hovered.y, innerWidth, innerHeight);
      place();
      window.addEventListener("resize", place);
      return () => window.removeEventListener("resize", place);
    }
    if (!pinned) return;
    const stage = tip.parentElement;
    if (!stage) return;
    const place = () => {
      const w = stage.clientWidth,
        h = stage.clientHeight;
      placeTipAtPoint(tip, anchor?.x ?? w / 2, anchor?.y ?? h / 2, w, h);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [hovered, pinned, anchor]);
  if (hovered) {
    return (
      <div
        key="hover"
        ref={ref}
        className="eng-tip"
        style={{ left: hovered.x + 14, top: hovered.y + 14, maxWidth: "calc(100vw - 16px)" }}
      >
        <b>{hovered.name}</b>
        {hovered.note && <span>{hovered.note}</span>}
      </div>
    );
  }
  if (!pinned) return null;
  return (
    <div key="selected" ref={ref} className="eng-tip eng-tip-selected" role="status" aria-live="polite">
      <div className="eng-tip-head">
        <b>{pinned.name}</b>
        <button
          type="button"
          className="eng-tip-close"
          aria-label="Dismiss part label"
          onClick={() => {
            useHover.setState({ hover: null });
            inspection.getState().select(null);
          }}
        >
          ×
        </button>
      </div>
      {pinned.note && <span>{pinned.note}</span>}
    </div>
  );
}
