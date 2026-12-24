"use client";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { sysOf, useAircraft } from "@/lib/fleet";
import type { AircraftDef } from "@/aircraft/types";
import { outlineMat, shellUniforms } from "@/lib/materials";
import { V, clamp, ease } from "@/lib/math";
import { partObjects, registerSceneCamera, view } from "@/lib/registry";
import { palette } from "@/lib/systems";
import { nextFrame, setBuild, useBuild } from "@/lib/build";
import { markAircraftSceneReady } from "@/lib/aircraft-session";
import { prepareGeometry } from "@/lib/mesh/prebuilt";
import { airplaneBounds, CAMERA_FOV, cameraFitDistance as fitDist, viewPresetCamera } from "@/lib/camera";
import {
  placeTipAtPoint,
  projectToStage,
  useAircraftHover,
  useView,
  type AircraftSessionOwner,
  type CamRequest,
} from "@/lib/view";
import { useSceneRendering } from "@/lib/useSceneRendering";
import type { PickInfo } from "./Part";
import { PinDeclutter, pinPolicy } from "./PinDeclutter";
import { PartAnimationScope } from "./PartAnimations";
import { Ground } from "./Ground";

/**
 * Camera views are framed for the desktop viewport (about 0.9 wide per unit height). On narrower or portrait
 * viewports, back the camera off along its line of sight so the same system stays in frame.
 */
/** How far (m, squared) the camera or its target must go from where a press found them to count as moved. */
const MOVED = 1e-6;

/** OrbitControls owns mutable damping state; clear its accumulated motion before a camera flight. */
function clearDamping(controls: OrbitControlsImpl) {
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = true;
}

/**
 * Animates the camera to the latest requested view before OrbitControls updates; any user drag cancels the flight.
 * Saved restores wait for the stage measurement. While an airplane is building, an overview preset waits for the
 * complete model bounds; a real user camera move meanwhile drops it, while a tap leaves it pending.
 */
function CameraRig({ owner }: { owner: AircraftSessionOwner }) {
  const cam = useView((x) => x.cam);
  const building = useBuild((b) => b.stage !== "ready");
  // An overview preset waits for complete bounds; a user drag consumes the held request.
  const held = useRef<CamRequest | null>(null);
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const scene = useThree((s) => s.scene);
  // Only an untouched, applied overview preset follows viewport changes.
  const presetSize = useRef<{ request: CamRequest; width: number; height: number } | null>(null);
  const applied = useRef<[typeof cam, typeof controls, typeof camera] | null>(null);
  const flight = useRef<{
    fp: THREE.Vector3;
    ft: THREE.Vector3;
    tp: THREE.Vector3;
    tt: THREE.Vector3;
    t0: number;
  } | null>(null);
  /** Camera and target at the user's last press (re-noted after a viewport fit), until the camera moves or is moved. */
  const press = useRef<{ p: THREE.Vector3; t: THREE.Vector3 } | null>(null);

  // Expected pose after programmatic fits/flights; also detects wheel/keyboard moves without a press.
  const pose = useRef<{ p: THREE.Vector3; t: THREE.Vector3 } | null>(null);

  const fit = fitDist(size.width / size.height);
  const previousFit = useRef(1);
  // Fit the starting view and preserve the user's orbit/zoom when the viewport changes shape.
  useEffect(() => {
    if (!controls) return;
    const ratio = fit / previousFit.current;
    previousFit.current = fit;
    camera.position
      .sub(controls.target)
      .multiplyScalar(ratio)
      .clampLength(controls.minDistance, controls.maxDistance)
      .add(controls.target);
    pose.current = { p: camera.position.clone(), t: controls.target.clone() };
    const f = flight.current;
    if (f) {
      f.fp.sub(f.ft).multiplyScalar(ratio).add(f.ft);
      f.tp.sub(f.tt).multiplyScalar(ratio).add(f.tt);
    }
    // the fit's own motion isn't the user's; a press still held is measured from here on
    const held = press.current;
    if (held) {
      held.p.copy(camera.position);
      held.t.copy(controls.target);
    }
  }, [controls, camera, fit]);

  // Apply requests before OrbitControls updates, so their own motion cannot count as a drag.
  const applyRequest = () => {
    if (useView.getState().session !== owner || useView.getState().cam !== cam) return;
    const prev = applied.current;
    applied.current = cam && controls ? prev : null;
    if (!cam || !controls || previousFit.current !== fit) return;
    if (presetSize.current?.request !== cam) presetSize.current = null;
    if (prev && prev[0] === cam && prev[1] === controls && prev[2] === camera) {
      const last = presetSize.current;
      if (last && (last.width !== size.width || last.height !== size.height)) {
        const model = scene.getObjectByName("aircraft-model");
        if (!building && model && cam.preset && camera instanceof THREE.PerspectiveCamera) {
          const [p, t] = viewPresetCamera(
            cam.preset,
            cam.p,
            cam.t,
            airplaneBounds(model),
            camera.fov,
            size.width / size.height,
          );
          flight.current = null;
          clearDamping(controls);
          camera.position.set(...p);
          controls.target.set(...t);
          press.current = null;
          pose.current = { p: camera.position.clone(), t: controls.target.clone() };
          presetSize.current = { request: cam, width: size.width, height: size.height };
        }
      }
      return;
    }
    if (building && cam.preset && useView.getState().sys === "overview") {
      held.current = cam;
      return;
    }
    // A saved restore must wait for the canvas to measure the stage, before any orbit-limit clamp.
    if (cam.restore) {
      const rect = controls.domElement?.parentElement?.getBoundingClientRect();
      const walking = controls.domElement?.closest(".app.walking");
      if (walking || (rect && (rect.width !== size.width || rect.height !== size.height))) {
        flight.current = null;
        press.current = null;
        return;
      }
    }
    applied.current = [cam, controls, camera];
    held.current = null;
    press.current = null;
    // drop any momentum left from a drag (damping would keep turning the camera after the jump or flight);
    // an update with damping off zeroes it, then the camera is put back where it was
    const p0 = camera.position.clone(),
      t0 = controls.target.clone();
    clearDamping(controls);
    camera.position.copy(p0);
    controls.target.copy(t0);
    // only the overview fits the model's bounds; a system's preset needs no model (it may still be building)
    const overview = useView.getState().sys === "overview",
      model = overview ? scene.getObjectByName("aircraft-model") : undefined;
    const fitted =
      cam.preset && (model || !overview) && camera instanceof THREE.PerspectiveCamera
        ? viewPresetCamera(
            cam.preset,
            cam.p,
            cam.t,
            model ? airplaneBounds(model) : null,
            camera.fov,
            size.width / size.height,
          )
        : null;
    presetSize.current =
      fitted && cam.preset && overview ? { request: cam, width: size.width, height: size.height } : null;
    const [p, t] = fitted ?? [cam.p, cam.t];
    const tt = V(...t),
      tp = V(...p)
        .sub(tt)
        .multiplyScalar(fitted || cam.exact ? 1 : fitDist(size.width / size.height))
        .add(tt);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      flight.current = null;
      camera.position.copy(tp);
      controls.target.copy(tt);
      pose.current = { p: camera.position.clone(), t: controls.target.clone() };
      return;
    }
    flight.current = { fp: camera.position.clone(), ft: controls.target.clone(), tp, tt, t0: performance.now() };
  };
  useFrame(applyRequest, -2);

  useEffect(() => {
    if (owner) return registerSceneCamera(owner, camera, controls?.target ?? null);
  }, [owner, camera, controls]);

  useEffect(() => {
    if (!controls) return;
    // a press stops a flight; it counts as a camera move only once the camera moves (a tap just shows a part's note)
    const start = () => {
      flight.current = null;
      press.current = { p: camera.position.clone(), t: controls.target.clone() };
    };
    const change = () => {
      if (useView.getState().session !== owner) return;
      const was = press.current ?? (held.current || presetSize.current ? pose.current : null);
      if (!was) return;
      if (camera.position.distanceToSquared(was.p) < MOVED && controls.target.distanceToSquared(was.t) < MOVED) return;
      press.current = null;
      pose.current = { p: camera.position.clone(), t: controls.target.clone() };
      presetSize.current = null;
      applied.current = [useView.getState().cam, controls, camera];
      held.current = null;
      view.moves++;
    };
    controls.addEventListener("start", start);
    controls.addEventListener("change", change);
    return () => {
      controls.removeEventListener("start", start);
      controls.removeEventListener("change", change);
    };
  }, [controls, camera, owner]);

  useFrame(() => {
    if (useView.getState().session !== owner) return;
    const f = flight.current;
    if (!f || !controls) return;
    const u = clamp((performance.now() - f.t0) / 1000, 0, 1),
      e = ease(u);
    camera.position.lerpVectors(f.fp, f.tp, e);
    controls.target.lerpVectors(f.ft, f.tt, e);
    pose.current = { p: camera.position.clone(), t: controls.target.clone() };
    if (u >= 1) flight.current = null;
  });
  return null;
}

/** Keeps shared shader/line materials in step with theme and x-ray mode. */
function MaterialSync() {
  const theme = useView((x) => x.theme);
  const xray = useView((x) => x.xray);
  useEffect(() => {
    shellUniforms.uColor.value.set(palette(theme).shell);
    shellUniforms.uOpacity.value = theme === "dark" ? 0.55 : 0.6;
    outlineMat.color.set(xray ? palette(theme).shell : "#10171C");
    outlineMat.opacity = xray ? 0.75 : 0.9;
  }, [theme, xray]);
  return null;
}

/* ---------- hover and selection: prefer a real part over the ghost shell in front of it ---------- */
function pickFromEvent(
  e: ThreeEvent<MouseEvent>,
): { pick: PickInfo; object: THREE.Object3D; point: THREE.Vector3 } | null {
  const { sys, xray } = useView.getState();
  const cands = e.intersections.filter((h) => {
    const p = h.object.userData?.pick as PickInfo | undefined;
    return p && h.object.visible && (sys === "overview" || p.shell || p.sys.includes(sys));
  });
  // only the X-ray ghost skin can be seen through; the solid skin hides what is behind it
  const hit = xray ? (cands.find((h) => !(h.object.userData.pick as PickInfo).shell) ?? cands[0]) : cands[0];
  return hit ? { pick: hit.object.userData.pick as PickInfo, object: hit.object, point: hit.point } : null;
}

function usePicker() {
  const setHover = useAircraftHover((x) => x.setHover);
  const setSelected = useAircraftHover((x) => x.setSelected);
  return {
    onMove: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.buttons) {
        setHover(null);
        return;
      }
      const hit = pickFromEvent(e);
      const p = hit?.pick;
      setHover(
        p ? { name: p.name, note: p.note, color: p.color, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY } : null,
      );
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 4) return;
      e.stopPropagation();
      const hit = pickFromEvent(e);
      const current = useAircraftHover.getState().selected;
      setHover(null);
      if (!hit || current?.name === hit.pick.name) {
        setSelected(null);
        return;
      }
      hit.object.updateWorldMatrix(true, false);
      setSelected({
        name: hit.pick.name,
        note: hit.pick.note,
        color: hit.pick.color,
        x: e.nativeEvent.offsetX,
        y: e.nativeEvent.offsetY,
        anchor: { object: hit.object, local: hit.object.worldToLocal(hit.point.clone()) },
      });
    },
  };
}

function isAttachedVisible(object: THREE.Object3D, scene: THREE.Scene) {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (!current.visible) return false;
    if (current === scene) return true;
    current = current.parent;
  }
  return false;
}

/** Keeps the selected part's tooltip anchored right beside its 3D location as the camera or moving parts shift. */
function SelectedTipSync() {
  const world = useRef(new THREE.Vector3());
  const last = useRef<{ el: HTMLElement | null; name: string; x: number; y: number }>({
    el: null,
    name: "",
    x: NaN,
    y: NaN,
  });
  useFrame(({ camera, gl, scene, size }) => {
    const { hover, selected } = useAircraftHover.getState();
    if (!selected || (hover && hover.name !== selected.name)) {
      last.current.el = null;
      return;
    }
    const stage = gl.domElement.closest<HTMLElement>(".stage") ?? gl.domElement.parentElement;
    const el = stage?.querySelector<HTMLElement>(".tip.tip-selected") ?? null;
    if (!stage || !el) {
      last.current.el = null;
      return;
    }
    const tmp = world.current;
    let hasPoint = false;
    if (selected.anchor && isAttachedVisible(selected.anchor.object, scene)) {
      selected.anchor.object.updateWorldMatrix(true, false);
      tmp.copy(selected.anchor.local).applyMatrix4(selected.anchor.object.matrixWorld);
      hasPoint = true;
    } else {
      const mesh = partObjects.get(selected.name);
      if (mesh && isAttachedVisible(mesh, scene)) {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        mesh.updateWorldMatrix(true, false);
        tmp.copy(mesh.geometry.boundingSphere!.center).applyMatrix4(mesh.matrixWorld);
        hasPoint = true;
      }
    }
    if (!hasPoint) return;
    const pt = projectToStage(tmp, camera, size.width, size.height);
    if (!pt) return;
    const prev = last.current;
    if (prev.el === el && prev.name === selected.name && Math.abs(prev.x - pt.x) < 0.5 && Math.abs(prev.y - pt.y) < 0.5)
      return;
    prev.el = el;
    prev.name = selected.name;
    prev.x = pt.x;
    prev.y = pt.y;
    placeTipAtPoint(el, pt.x, pt.y, stage.clientWidth, stage.clientHeight);
  });
  return null;
}

/**
 * The loader's end for an airplane built in one go: "airframe" before its deferred model mounts, "ready" with the first frame
 * whose model group has content (the model may mount a frame or more after the scene, e.g. after starting its shader
 * compile).
 */
function BuildMarks({
  modelRef,
  owner,
}: {
  modelRef: React.RefObject<THREE.Group | null>;
  owner: AircraftSessionOwner;
}) {
  // in the commit, so no frame can come between it and the mount
  useLayoutEffect(() => {
    if (useView.getState().session === owner) setBuild("airframe");
  }, [owner]);
  useFrame(() => {
    if (
      useView.getState().session === owner &&
      useBuild.getState().stage !== "ready" &&
      modelRef.current?.children.length
    ) {
      setBuild("ready");
      markAircraftSceneReady(owner);
    }
  });
  return null;
}

/** One airplane: the root group (rotation pivot) around the picking group with the model inside. */
function AircraftScene({ def, owner }: { def: AircraftDef; owner: AircraftSessionOwner }) {
  const rootRef = useRef<THREE.Group>(null);
  const modelRef = useRef<THREE.Group>(null);
  const groundRef = useRef<THREE.Group>(null);
  const theme = useView((x) => x.theme);
  const { onMove, onClick } = usePicker();
  const setHover = useAircraftHover((x) => x.setHover);
  const { Model, Overlay } = def;
  // A one-shot model can block in render while it builds geometry. Commit the loader and give the browser a paint
  // before mounting it. Switching airplanes is a route change that unmounts the scene, cancelling an obsolete deferred mount.
  const [mountModel, setMountModel] = useState(!!def.progressive);
  const [loadError, setLoadError] = useState<Error | null>(null);
  useEffect(() => {
    if (def.progressive) return;
    let current = true;
    void nextFrame()
      .then(async () => {
        if (!current) return;
        if (def.labels) await prepareGeometry(def.labels.cat);
        if (current) setMountModel(true);
      })
      .catch((error: unknown) => {
        if (current) setLoadError(error instanceof Error ? error : new Error(String(error)));
      });
    return () => {
      current = false;
    };
  }, [def]);
  const pins = useMemo(() => (def.labels ? pinPolicy(def.labels.cat, def.labels.inside) : {}), [def]);
  if (loadError) throw loadError;
  return (
    <>
      <Ground
        groundRef={groundRef}
        modelRef={modelRef}
        y={def.groundY}
        color={palette(theme).grid}
        dark={theme === "dark"}
      />
      <group ref={rootRef} position={[def.pivotX, 0, 0]}>
        {/* Touch has no hover: a tap (a click that is not the end of a drag) shows the note the same way.
            Switching airplane remounts the model. Parts, shells and control surfaces reuse cached geometry and shared
            materials (passed as props, which R3F never disposes); R3F disposes JSX-created geometry and materials, and
            Flows, Screens, Tanks, LightFX, Links and WindowOutlines free what they build. */}
        <group
          name="aircraft-model"
          ref={modelRef}
          position={[-def.pivotX, 0, 0]}
          onPointerMove={onMove}
          onClick={onClick}
          onPointerOut={() => setHover(null)}
        >
          {mountModel && (
            <PartAnimationScope owner={owner}>
              <Model />
            </PartAnimationScope>
          )}
        </group>
      </group>
      {mountModel && Overlay && <Overlay rootRef={rootRef} modelRef={modelRef} groundRef={groundRef} />}
      {!def.progressive && <BuildMarks modelRef={modelRef} owner={owner} />}
      <PinDeclutter {...pins} />
    </>
  );
}

/** Pre-r155 light intensities × π for physically-based lighting. */
const LIGHTS = {
  standard: { sky: 0.85, ground: "#445566", key: 0.9, fill: 0.35 },
  /** For white paint: keeps upward-facing skin below pure white and lifts the underside. */
  whitePaint: { sky: 0.5, ground: "#8894A0", key: 0.5, fill: 0.2 },
};

function SceneLights({ whitePaint }: { whitePaint?: boolean }) {
  const xray = useView((x) => x.xray);
  const { sky, ground, key, fill } = LIGHTS[whitePaint && !xray ? "whitePaint" : "standard"];
  return (
    <>
      <hemisphereLight args={["#ffffff", ground, sky * Math.PI]} />
      <directionalLight position={[6, 10, 5]} intensity={key * Math.PI} />
      <directionalLight position={[-6, 3, -6]} intensity={fill * Math.PI} />
    </>
  );
}

export default function Scene({ owner }: { owner: AircraftSessionOwner }) {
  const def = useAircraft();
  const rendering = useSceneRendering();
  const theme = useView((x) => x.theme);
  const spin = useView((x) => x.spin);
  const pal = palette(theme);
  // initial camera only: later moves are camera flights, so the controls' target prop must stay stable
  const [[startPos, startTarget]] = useState(() => sysOf(def, useView.getState().sys).cam);
  const pointerDown = useRef<{ x: number; y: number } | null>(null);

  return (
    <Canvas
      flat
      {...rendering}
      camera={{ fov: CAMERA_FOV, near: 0.05, far: 400, position: startPos }}
      onCreated={({ gl }) => {
        gl.localClippingEnabled = true;
      }}
      onPointerDown={(e) => {
        pointerDown.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMissed={(e) => {
        const down = pointerDown.current;
        pointerDown.current = null;
        useAircraftHover.getState().setHover(null);
        if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4) {
          useAircraftHover.getState().setSelected(null);
        }
      }}
      aria-label={`3D model of the ${def.name} and its systems`}
    >
      <color attach="background" args={[pal.scene]} />
      <SceneLights whitePaint={def.whitePaint} />
      <MaterialSync />
      <AircraftScene def={def} owner={owner} />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={0.4}
        maxDistance={70}
        autoRotate={spin}
        autoRotateSpeed={0.6}
        target={startTarget}
      />
      <CameraRig owner={owner} />
      <SelectedTipSync />
    </Canvas>
  );
}
