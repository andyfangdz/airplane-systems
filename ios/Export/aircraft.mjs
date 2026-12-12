import { paint } from "./paint.mjs";
import { createElement } from "react";
import { row, sample, writeMesh } from "./mesh.mjs";

export async function airplane(meta, load, output) {
  const { id } = meta;
  const source = (path) => load("aircraft/" + id + "/" + path);
  const { mountScene } = await load("tests/engine-mount.ts");
  const { useView } = await load("lib/view.ts");
  const { specGeo } = await load("lib/catalogue.ts");
  const { sysColor } = await load("lib/systems.ts");
  const { CAT, TAIL_SHELLS = [], PROP, DOOR_POSE } = await source("parts/index.ts");
  const { Model } = await source("Airplane.tsx");
  // The SR22T sets the cabin skin and glass in a frame callback, after mounting.
  const doorPaint = id === "sr22t" ? (await source("geometry.ts")).paintSkin : undefined;
  useView.setState({ ac: id, xray: true, labels: false, sys: "overview" });
  const mounted = await mountScene(createElement(Model));
  try {
    const specs = new Map([...CAT.shells, ...TAIL_SHELLS, ...CAT.surfaces].map((p) => [specGeo(p), p]));
    const rows = [],
      found = new Set();
    mounted.scene.traverseVisible((mesh) => {
      if (!mesh.isMesh || !mesh.geometry.attributes.position.count) return;
      const part = mesh.userData.spec ?? specs.get(mesh.geometry);
      const p = part ?? mesh.userData.pick;
      // Ignore the duplicate tank fill mesh (the clipped volume is a WebGL effect).
      if (!p) return;
      if (part) found.add(part);
      const sys = p.sys ?? ["airframe"];
      const entry = row(mesh, {
        id: part?.id ?? (part?.key ? "surface:" + part.key : undefined),
        name: p.name ?? "",
        note: p.note ?? "",
        sys,
        skin: !p.sys || !!p.fairing || !!p.axis || !!p.plate,
        color: p.color ?? sysColor(sys[0], "light"),
        solid: p.solidColor ? parseInt(p.solidColor.slice(1), 16) : undefined,
        prop: p.parent?.startsWith("blade:") ? PROP : undefined,
      });
      entry.source = part;
      if (doorPaint && p.fairing && p.parent?.startsWith("door:")) {
        if (p.name === "Door window") entry.metadata.solid = parseInt(p.color.slice(1), 16);
        else entry.source = { ...part, skin: doorPaint };
      }
      rows.push(entry);
    });
    for (const p of [...CAT.visibleSnapshot(), ...CAT.shells, ...TAIL_SHELLS, ...CAT.surfaces]) {
      if (!found.has(p) && specGeo(p).attributes.position.count) throw Error(id + ": missing " + p.id);
    }
    let walk = [];
    if (id === "falcon6x") {
      const { useFlaperonStudy } = await source("flaperons.ts");
      for (const pose of ["left", "right", "lift"])
        sample(rows, pose, 1, (t) => {
          useFlaperonStudy.setState({ pose: t ? pose : "neutral" });
          mounted.frame();
        });
    } else {
      const binding = Object.values(await source("store.ts")).find((value) => value?.current && value?.activate);
      const sim = binding.current(),
        { live, store } = sim;
      const { walk: tour } = await source("walk.ts");
      walk = tour.walkSteps(store.getState().s).map((step) => {
        const { p, t } = tour.stepPose(step),
          spot = tour.stepSpot(step);
        const { text, standard, steps, note, why, ref, technique } = step.item;
        const { title, warning, note: stationNote } = step.station;
        return { title, warning, stationNote, text, standard, steps, note, why, ref, technique, cam: [p, t], ...spot };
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
          });
      }
    }
    await paint(id, rows, output);
    await writeMesh(output, id, rows, walk);
    return {
      ...meta,
      category: "Airplanes",
      systems: meta.systems.map((s) => ({ ...s, color: parseInt(sysColor(s.id, "light").slice(1), 16) })),
    };
  } finally {
    await mounted.unmount();
  }
}
