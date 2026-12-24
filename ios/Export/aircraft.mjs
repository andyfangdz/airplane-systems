import { act } from "@react-three/fiber";
import { paint } from "./paint.mjs";
import { createElement } from "react";
import { Color, Mesh } from "three";
import { faceAtlas, row, sample, writeMesh } from "./mesh.mjs";

export async function airplane(meta, load, output) {
  const { id } = meta;
  const source = (path) => load("aircraft/" + id + "/" + path);
  const { mountScene } = await load("tests/engine-mount.ts");
  const { useView } = await load("lib/view.ts");
  const { solidFinish, specGeo } = await load("lib/catalogue.ts");
  const { sysColor } = await load("lib/systems.ts");
  const { finishMat, SKIN_INTERIOR } = await load("lib/materials.ts");
  const { DOOR_INTERIOR } = await load("lib/doors.ts");
  const { CAT, TAIL_SHELLS = [], PROP, DOOR_POSE } = await source("parts/index.ts");
  const { Model } = await source("Airplane.tsx");
  // The SR22T sets the cabin skin and glass in a frame callback, after mounting.
  const { GROUND_Y, paintSkin } = await source("geometry.ts");
  const doorPaint = id === "sr22t" ? paintSkin : undefined;
  useView.setState({ ac: id, xray: true, labels: false, sys: "overview" });
  const runtime =
    id === "falcon6x"
      ? null
      : Object.values(await source("store.ts")).find((value) => value?.current && value?.activate);
  const state = runtime?.current().store.getState().s;
  const defaultEquipment =
    state?.equip?.fiki ?? state?.avx?.dualAdahrs ?? state?.brs?.installed ?? state?.env?.extraVents;
  const mounted = await mountScene(createElement(Model));
  try {
    // Inspection patches coincide with the real skin. Ask the authored
    // visibility callback whether the patch needs a walk spotlight.
    function spotlightOnly(p, mesh) {
      if (!p.fairing || !p.anim || !p.name) return;
      const probe = new Mesh(mesh.geometry, mesh.material);
      p.anim(probe);
      if (probe.visible) return;
      const { spot } = useView.getState();
      try {
        useView.setState({ spot: { names: [p.name], side: 0 } });
        p.anim(probe);
        return probe.visible || undefined;
      } finally {
        useView.setState({ spot });
      }
    }
    // Interior trim and fairings ghost like the skin in X-ray but keep their own
    // color when solid. Everything else in the skin takes the exterior white.
    function solidColor(p, sys) {
      const color =
        (p.sys && !p.screen && solidFinish(p)) ??
        (p.sys && (p.fairing || p.plate) ? (p.color ?? sysColor(sys[0], "light")) : undefined);
      if (color) return new Color(color).getHex();
      return p.finish ? finishMat[p.finish].color.getHex() : undefined;
    }
    const specs = new Map([...CAT.shells, ...TAIL_SHELLS, ...CAT.surfaces].map((p) => [specGeo(p), p]));
    const rows = [],
      found = new Set();
    const collect = (mesh) => {
      if (!mesh.isMesh || !mesh.geometry.attributes.position.count) return;
      const part = mesh.userData.spec ?? specs.get(mesh.geometry);
      const p = part ?? mesh.userData.pick;
      // Ignore the duplicate tank fill mesh (the clipped volume is a WebGL effect).
      if (!p) return;
      if (part) found.add(part);
      const sys = p.sys ?? ["airframe"];
      const entry = row(mesh, {
        equipment: p.fitted ? p.fitted() === defaultEquipment : undefined,
        spotlightOnly: spotlightOnly(p, mesh),
        concealed: mesh.userData.concealed || p.concealed || undefined,
        // From the cabin the windows are clear.
        glazing: p.glazing || (doorPaint && p.name === "Door window") || undefined,
        screen: p.screen,
        face: p.screen && !["pfd", "mfd"].includes(p.screen) ? { px: p.px, size: p.size } : undefined,
        id: p.screen ? "screen:" + p.screen : (part?.id ?? (part?.key ? "surface:" + part.key : undefined)),
        name: p.name ?? "",
        note: p.note ?? "",
        sys,
        skin: !p.sys || !!p.fairing || !!p.axis || !!p.plate,
        color: p.color ?? sysColor(sys[0], "light"),
        // The web draws plates as clear glass. Keep the structural ones solid here.
        glass: (p.plate && !sys.includes("airframe")) || undefined,
        solid: solidColor(p, sys),
        prop: p.parent?.startsWith("blade:") ? PROP : undefined,
      });
      entry.source = part;
      if (doorPaint && p.fairing && p.parent?.startsWith("door:")) {
        if (p.name === "Door window") entry.metadata.solid = parseInt(p.color.slice(1), 16);
        else {
          entry.source = { ...part, skin: doorPaint };
          entry.metadata.interior = parseInt(DOOR_INTERIOR.slice(1), 16);
        }
      }
      rows.push(entry);
    };
    // The export mounts parts without their animations. These span two fittings, so they have no other resting place.
    const struts = [];
    mounted.scene.traverse((mesh) => {
      const spec = mesh.userData.spec;
      if (id === "sr22t" && spec?.anim && /strut|lanyard/i.test(spec.name ?? ""))
        struts.push({ mesh, anim: spec.anim });
    });
    const span = () => {
      for (const { mesh, anim } of struts) {
        anim(mesh, 0);
        if (mesh.userData.spec.name === "Gas strut piston") {
          // A rigid rod that slides out of the barrel. Stretching it isn't a pose the app can interpolate.
          mesh.translateY(0.13 - mesh.scale.y / 2);
          mesh.scale.y = 0.26;
        }
        mesh.updateMatrixWorld(true);
      }
    };
    span();
    await act(async () => mounted.scene.traverseVisible(collect));
    for (const p of [...CAT.visibleSnapshot(), ...CAT.shells, ...TAIL_SHELLS, ...CAT.surfaces]) {
      if (!found.has(p) && specGeo(p).attributes.position.count) throw Error(id + ": missing " + p.id);
    }
    const walk = [],
      standardWalk = [];
    if (id === "falcon6x") {
      const { setFraction } = await source("entry-study.ts");
      sample(rows, "entry", 16, (t) => {
        setFraction(t);
        for (const { mesh, source } of rows) if (source?.anim) source.anim(mesh);
        mounted.scene.updateMatrixWorld(true);
      });
      const { useFlaperonStudy } = await source("flaperons.ts");
      for (const pose of ["left", "right", "lift"])
        sample(rows, pose, 1, (t) => {
          useFlaperonStudy.setState({ pose: t ? pose : "neutral" });
          mounted.frame();
        });
    } else {
      const { live, store } = runtime.current();
      // Capture each step on the web walk's own temporary ramp fork. Visit in
      // reverse to sample settled positions even when a motor would animate.
      const { walkController: controller } = await source("walk-store.ts");
      const tour = controller.logic;
      function studySteps(destination) {
        controller.open(1);
        try {
          controller.begin();
          const steps = controller.session().steps;
          for (let i = steps.length - 1; i >= 0; --i) {
            controller.goStep(i);
            const step = steps[i],
              current = runtime.current();
            const { p, t } = tour.stepPose(step),
              spot = tour.stepSpot(step);
            const { text, standard, steps: detail, note, why, ref, technique } = step.item;
            const { title, warning, note: stationNote } = step.station;
            const motion = { flaps: current.live.flapAng / 45 };
            if (id === "m20c") motion.gear = 1 - current.live.gearFrac;
            destination[i] = {
              title,
              warning,
              stationNote,
              text,
              standard,
              steps: detail,
              note,
              why,
              ref,
              technique,
              cam: [p, t],
              ...spot,
              motion,
            };
          }
        } finally {
          controller.close();
        }
      }
      await act(async () => {
        studySteps(walk);
        if (id === "sr22t") {
          const setFiki = (value) =>
            store.getState().update((s) => {
              s.equip.fiki = value;
            });
          setFiki(false);
          try {
            studySteps(standardWalk);
          } finally {
            setFiki(state.equip.fiki);
          }
        }
      });
      for (const axis of ["pitch", "roll", "yaw"]) {
        for (const sign of [1, -1]) {
          sample(rows, axis + sign, 4, (t) => {
            store.getState().update((s) => {
              s.ctrl[axis] = sign * t;
            });
            for (const key of ["eff", "ctl"]) if (live[key]) live[key] = { ...live[key], [axis]: sign * t };
            mounted.frame();
          });
        }
      }
      sample(rows, "flaps", 6, (t) => {
        live.flapAng = t * 45;
        mounted.frame();
      });
      if (id === "m20c")
        sample(rows, "gear", 10, (t) => {
          live.gearFrac = 1 - t;
          mounted.frame();
        });
      if (id === "da40") {
        // Openings in Airplane.tsx are driven by the rendered time step. Sample their
        // ground travel independently, including the strut mounting coordinates.
        live.rpm = 0;
        store.getState().update((s) => {
          s.air = false;
        });
        for (const key of ["canopy", "rear"]) {
          const group = rows.find((r) => r.mesh.userData.spec?.parent === (key === "canopy" ? "canopy" : "door")).mesh
            .parent;
          store.getState().update((s) => {
            if (key === "canopy") s.doors.canopy = "OPEN";
            else s.doors.rear = false;
          });
          mounted.frame(1);
          const end = group.quaternion.clone();
          sample(rows, "door:" + key, 8, (t) => {
            group.quaternion.identity().slerp(end, t);
            mounted.frame();
          });
          store.getState().update((s) => {
            if (key === "canopy") s.doors.canopy = "CLOSED";
            else s.doors.rear = true;
          });
        }
      } else if (id === "sr22t" || DOOR_POSE) {
        const doors = live.doors ?? DOOR_POSE;
        for (const key of Object.keys(doors))
          sample(rows, "door:" + key, 8, (t) => {
            doors[key] = t;
            mounted.frame();
            span();
          });
      }
    }
    await paint(id, rows, output, SKIN_INTERIOR);
    await writeMesh(output, id, rows, { walk, standardWalk, groundY: GROUND_Y, faces: faceAtlas(rows) });
    return {
      ...meta,
      category: "Airplanes",
      systems: meta.systems.map((s) => ({ ...s, color: parseInt(sysColor(s.id, "light").slice(1), 16) })),
    };
  } finally {
    await mounted.unmount();
  }
}
