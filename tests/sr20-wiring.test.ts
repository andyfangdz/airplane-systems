/** POH 11934-005 Figs 7-10, 7-11 and 7-20. Placement checks are for the study model. */
import { Matrix4, Triangle, TubeGeometry, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { curveOf } from "@/lib/geometry";
import { toV } from "@/lib/math";
import { CAT, LIGHTS } from "@/aircraft/sr20/parts";
import { FLOWS } from "@/aircraft/sr20/flows";
import { allGroups, engineHidden } from "@/aircraft/sr20/engine-groups";
import {
  electricalAvionicsDepthRates,
  ELECTRICAL_AVIONICS_DEPTH_FLOWS,
} from "@/aircraft/sr20/electrical-avionics-depth-flow";
import { initialSim, solve, type Sim } from "@/aircraft/sr20/model";
import { ENGINE_SIGNAL, WING_HARNESS, BAT2_CONTROL } from "@/aircraft/sr20/parts/electrical-harness";
import { FUSE, wLE, wC } from "@/aircraft/sr20/geometry";
import { TANK_CHORD, TANK_SPAN } from "@/aircraft/sr20/wing-installation";
import { namedPart, partBounds, worldGeometry } from "./placement-helpers";
import { edgeCrossing, tris } from "./mesh-clearance";
import { patched, type Patch } from "./helpers";

const flow = (key: string) => {
  const f = FLOWS.find((f) => f.key === key);
  if (!f) throw Error(key);
  return f;
};
const bounds = (name: string) => partBounds(namedPart(CAT, name));
const rates = (patch: Patch<Sim>) => {
  const s = patched(initialSim, patch);
  return electricalAvionicsDepthRates(s, solve(s));
};

describe("SR20 G6 electrical installation", () => {
  it("keeps the firewall equipment and underfloor boxes clear of unrelated hardware (POH 7-49, 7-89)", () => {
    for (const [unit, neighbours] of [
      [
        "BAT 1 — 24 V, 11 Ah",
        [
          "Air/oil separator",
          "SlickSTART magneto booster",
          "Brake fluid reservoir",
          "Aft cooling baffle",
          "Tubular steel engine mount",
        ],
      ],
      ["Master Control Unit", ["Oil cooler", "Oil cooler diffuser / bracket", "Oil cooler air duct"]],
      ["MFD cooling fan", ["ECS controller"]],
      [
        "Convenience system controller",
        ["Roll servo capstan", "Servo slip clutch", "Servo capstan bridle wrap", "Cabin floor covering"],
      ],
      ["GTS 800 traffic processor (optional)", ["Front seat position control", "Cabin floor covering"]],
      ["KN 63 DME receiver (optional)", ["Cabin floor covering"]],
      ["WX-500 processor (optional)", ["Cabin floor covering"]],
    ] as const) {
      const box = bounds(unit);
      for (const name of neighbours) {
        const others = CAT.parts.filter((p) => p.name === name);
        expect(others.length, name).toBeGreaterThan(0);
        for (const other of others) expect(box.intersectsBox(partBounds(other)), unit + " / " + name).toBe(false);
      }
    }
    const seat = bounds("Rear seat (2+1 bench)"),
      controller = bounds("Convenience system controller");
    expect(controller.min.z).toBeGreaterThan(0);
    expect(controller.max.y).toBeLessThan(seat.min.y);
    expect(controller.min.x).toBeGreaterThan(seat.min.x);
    expect(controller.max.x).toBeLessThan(seat.max.x);
    for (const name of ["Roll trim relay", "Flap relay"]) {
      const pair = CAT.parts.filter((p) => p.name === name);
      expect(pair).toHaveLength(2);
      for (const p of pair) expect(p.pos![2], name).toBeGreaterThan(0);
    }
  });

  it("lands master commands, starter and engine data on the hardware drawn in the model (POH 7-55–56, 7-79)", () => {
    for (const [key, start, finish] of [
      ["engineData", "Engine sensor harness / firewall connector", "GEA 71/71B Engine Airframe Unit"],
      ["starterCable", "Starter relay", "Starter motor"],
      ["pLeadL", "Ignition key switch", "Left magneto"],
      ["pLeadR", "Ignition key switch", "Right magneto"],
      ["bat1", "BAT 1 — 24 V, 11 Ah", "BAT 1 relay"],
      ["bat2", "BAT 2 relay", "Circuit breaker panel"],
      ["avionicsMaster", "AVIONICS switch", "Avionics master relays"],
      ["avionicsFeed", "Circuit breaker panel", "Avionics master relays"],
      ["convController", "Circuit breaker panel", "Convenience system controller"],
      ["flapHarness", "Circuit breaker panel", "Flap actuator"],
      ["pitchTrimHarness", "Circuit breaker panel", "Pitch trim motor"],
      ["rollTrimHarness", "Circuit breaker panel", "Roll trim motor"],
    ]) {
      const { pts } = flow(key);
      expect(bounds(start).distanceToPoint(toV(pts[0])), key).toBeLessThan(1e-6);
      expect(bounds(finish).distanceToPoint(toV(pts.at(-1)!)), key).toBeLessThan(1e-6);
    }
    for (const n of [1, 2]) {
      const f = flow("altField" + n);
      for (const name of [`ALT ${n} switch`, `ALT ${n} field relay`])
        expect(
          f.pts.some((p) => bounds(name).containsPoint(toV(p))),
          name,
        ).toBe(true);
      expect(f.pts.at(-1)).toEqual(flow("alt" + n).pts[0]);
    }
    expect(BAT2_CONTROL[0]).toEqual(namedPart(CAT, "BAT 2 switch").pos);
    expect(BAT2_CONTROL.at(-1)).toEqual(namedPart(CAT, "BAT 2 relay").pos);
    expect(flow("engineData").pts).toBe(ENGINE_SIGNAL);
    expect(flow("engineData").tube).toBe(false);
    expect(flow("convBus").pts).toContainEqual(namedPart(CAT, "CONV bus fuse (5 A)").pos);
  });

  it("filters the sensor harness and its data together only in the engine view (POH 7-79)", () => {
    const harness = namedPart(CAT, "Engine sensor harness (firewall → GEA)");
    const hidden = { ...allGroups(), sensors: false };
    for (const spec of [harness, flow("engineData")]) {
      expect(engineHidden(spec, "engine", hidden)).toBe(true);
      expect(engineHidden(spec, "engine", allGroups())).toBe(false);
      expect(engineHidden(spec, "electrical", hidden)).toBe(false);
    }
  });

  it("connects each aerial at its skin mount and keeps both combination antenna services (POH 7-90)", () => {
    for (const [name, keys] of [
      ["COM 1 antenna", ["com1Coax"]],
      ["COM 2 antenna", ["com2Coax"]],
      ["GPS 1 antenna", ["gps1Coax", "xmCoax"]],
      ["GPS 2 / Iridium antenna", ["gps2Coax", "iridiumCoax"]],
      ["Traffic antenna, top (optional)", ["trafficTopCoax"]],
      ["Traffic antenna, bottom (optional)", ["trafficBottomCoax"]],
      ["DME antenna (optional)", ["dmeCoax"]],
      ["Stormscope antenna (optional)", ["wxCoax"]],
      ["Transponder antenna", ["xpdrCoax"]],
    ] as const) {
      const part = namedPart(CAT, name);
      const geometry = worldGeometry(part);
      const mesh = tris(geometry, new Matrix4());
      for (const key of keys) {
        const { pts } = flow(key);
        const pt = toV(/^(com|xpdr)/.test(key) ? pts.at(-1)! : pts[0]);
        const y = pt.y > 0 ? FUSE.topY(pt.x) : FUSE.lowerSkinY(pt.x, pt.z);
        expect(pt.y, key).toBeCloseTo(y, 6);
        expect(
          mesh.some(([a, b, c]) => new Triangle(a, b, c).closestPointToPoint(pt, new Vector3()).distanceTo(pt) < 1e-6),
          key,
        ).toBe(true);
      }
      geometry.dispose();
    }
  });

  it("keeps full cable tubes clear of the carry-through, underfloor equipment and moving parts", () => {
    const obstacles = [
      "Forward harness strap",
      "ELT mounting shelf",
      "ELT — Artex ELT 1000",
      "Main spar",
      "Spar cover",
      "A/C evaporator (optional)",
      "A/C condenser",
      "Roll servo — GSA 81",
      "Flap torque tube",
      "Console static water trap",
      "Static water trap",
      "Pitot water trap",
      "Right collector tank / sump",
      "Left collector tank / sump",
      "Oil cooler",
      "Oil cooler air duct",
    ];
    const solids = obstacles.flatMap((name) => {
      const parts = CAT.parts.filter((p) => p.name === name);
      expect(parts.length, name).toBeGreaterThan(0);
      return parts.map((part) => {
        const g = worldGeometry(part);
        const mesh = tris(g, new Matrix4());
        g.dispose();
        return { name, mesh };
      });
    });
    const cables = [
      ...ELECTRICAL_AVIONICS_DEPTH_FLOWS,
      ...FLOWS.filter((f) =>
        /^(engineData|starterCable|pLead|oat|fuelQty|brakeTemp|parkPosition|pitchTrimHarness|rollTrimHarness|flapHarness)/.test(
          f.key,
        ),
      ),
    ];
    const hits: string[] = [];
    for (const f of cables) {
      const c = curveOf(f.pts, f.tension ?? 0.3);
      const radius = f.key === "engineData" || f.key.startsWith("wingLights") ? 0.006 : f.r!;
      const g = new TubeGeometry(c, Math.max(24, Math.round(c.getLength() * 28)), radius, 6, false);
      const wire = tris(g, new Matrix4());
      for (const { name, mesh } of solids)
        if (edgeCrossing(mesh, wire) || edgeCrossing(wire, mesh)) hits.push(f.key + " / " + name);
      g.dispose();
    }
    expect(hits).toEqual([]);
  });

  it("keeps the fixed wingtip bundles forward of the tanks and sensor leads aft of them (AMM 28-10)", () => {
    for (const side of ["L", "R"] as const) {
      expect(flow("wingLights" + side).pts).toBe(WING_HARNESS[side]);
      expect(WING_HARNESS[side].at(-1)).toEqual(side === "L" ? LIGHTS.tipL : LIGHTS.tipR);
    }
    for (const key of ["wingLightsL", "wingLightsR", "magData", "magData2", "oat1", "oat2"]) {
      const f = flow(key);
      const points = curveOf(f.pts, f.tension ?? 0.3)
        .getSpacedPoints(600)
        .filter((p) => Math.abs(p.z) >= TANK_SPAN[0] && Math.abs(p.z) <= TANK_SPAN[1]);
      expect(points.length, key).toBeGreaterThan(0);
      const chords = points.map((p) => (wLE(p.z) - p.x) / wC(p.z));
      if (key.startsWith("wing")) expect(Math.max(...chords)).toBeLessThan(TANK_CHORD[0]);
      else expect(Math.min(...chords)).toBeGreaterThan(TANK_CHORD[1]);
    }
  });

  it("shows one direction through both BAT 2 cells and relay, including charging and isolation (POH 7-49–55)", () => {
    const backup = { eng: { running: false }, elec: { bat1: false } };
    expect(rates(backup).cb).toBe(-1);
    expect(rates({ ...backup, cb: { "ESSENTIAL POWER": true } }).cb).toBe(0);
    for (const [patch, sign] of [
      [{}, -1],
      [{ eng: { running: false } }, 1],
      [{ elec: { bat2: false } }, 0],
      [{ cb: { "BAT 2": true } }, 0],
    ] as const) {
      const r = rates(patch);
      for (const k of ["bat2Series", "bat2Contactor", "bat2"]) expect(Math.sign(r[k]), k).toBe(sign);
    }
  });

  it("separates switched avionics, optional receivers, wing lights and the direct BAT 1 feed (POH 7-52–61)", () => {
    const off = rates({ elec: { avionics: false, bat1: false, bat2: false, alt1: false, alt2: false } });
    expect(off.convBus).toBe(1);
    expect(off.convController).toBe(1);
    const pulled = rates({ cb: { "CONV LIGHTS": true } });
    expect(pulled.convBus).toBe(1);
    expect(pulled.convController).toBe(0);
    expect(rates({ elec: { fail: { bat1: true } } }).convBus).toBe(0);
    const avxOff = rates({ elec: { avionics: false } });
    for (const [breaker, keys] of [
      ["TRAFFIC", ["trafficTopCoax", "trafficBottomCoax"]],
      ["DME/ADF", ["dmeCoax"]],
      ["DATA LINK/WX", ["wxCoax", "xmCoax", "iridiumCoax"]],
      ["AVIONICS", ["avionicsFeed", "avionicsMaster"]],
    ] as const) {
      for (const key of keys) {
        expect(rates({})[key], key).toBe(1);
        expect(avxOff[key], key).toBe(0);
        expect(rates({ cb: { [breaker]: true } })[key], key).toBe(0);
      }
    }
    const lights = { nav: true, strobe: true };
    for (const k of ["wingLightsL", "wingLightsR"]) {
      expect(rates({ lights, cb: { "NAV LIGHTS": true } })[k]).toBe(1);
      expect(rates({ lights, cb: { "STROBE LIGHTS": true } })[k]).toBe(1);
      expect(rates({ lights, cb: { "NAV LIGHTS": true, "STROBE LIGHTS": true } })[k]).toBe(0);
      expect(rates({ lights: { nav: false, strobe: false } })[k]).toBe(0);
    }
  });
});
