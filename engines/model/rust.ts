import type { EngineSpec } from "../types";
import type { Controls, EngineState, Environment, Failures } from "./engine";
import { inductionCal } from "./induction";
import { displacementM3 } from "./performance";
import { ratedAirLbH as continentalAir } from "./fuel";
import { deckRefInHg, titContinuousMaxF, turboRef } from "./turbo";
import * as layout from "@/simulation/layout.generated";
import { pack, unpack } from "@/simulation/records";
import { invoke } from "@/simulation/wasm";

const mags = { OFF: 0, L: 1, R: 2, BOTH: 3, START: 4 };
const midpoint = ([a, b]: number[]) => (a + b) / 2;
const states = layout.EngineState.slice(0, layout.EngineState.indexOf("plunger"));
const cylinderStates = layout.Cylinder.slice(0, layout.Cylinder.indexOf("topFailed"));
const input = layout.EngineState.length;
const config = input + layout.EngineInput.length;
const cylinders = config + layout.EngineConfig.length + layout.Turbo.length;
const cache = new WeakMap<EngineSpec, Float64Array>();

// Keep the authored engine specs and chart provenance in one place. Only
// immutable installation data is cached. The caller supplies all mutable state.
function template(spec: EngineSpec, ratedGross: number, ratedAir: number) {
  const { calibration: k, induction: a, propeller: p, fuelSystem: f, performance: chart, turbo: t } = spec;
  const ind = inductionCal(spec);
  const carb = f.kind === "carburetor" ? f : undefined;
  const cont = f.kind === "continental" ? f : undefined;
  const injected = f.kind === "injected" ? f : undefined;
  const points: number[] = [];
  function curve(rows: number[][] = []) {
    points.push(rows.length);
    for (const [x, y] of rows) points.push(x, y);
  }
  curve(ind.vePoints);
  curve(f.kind !== "carburetor" ? f.nozzle.points : []);
  curve(cont?.fullRichLambda);
  curve(t?.compressorEta);
  points.push(chart.lines.length);
  for (const line of chart.lines) {
    if ("points" in line) {
      points.push(line.rpm, 0, 0);
      curve(line.points);
    } else {
      points.push(line.rpm, line.ftMap, line.hp20k);
      curve([line.a, line.b]);
    }
  }
  const size = cylinders + spec.geometry.cylinders.length * layout.Cylinder.length;
  const data = new Float64Array(size + points.length);
  data.set(points, size);
  const continental = chart.kind === "continental" ? chart : undefined;
  const fixed = p.control === "fixed-pitch";
  pack(data, config, layout.EngineConfig, {
    ...k,
    cylinders: spec.geometry.cylinders.length,
    cdAFull: ind.cdAFull,
    vd: displacementM3(spec),
    compression: spec.geometry.compressionRatio,
    ramEta: a?.ramEta ?? 0.7,
    altAirDeltaC: a?.altAirDeltaC ?? 15,
    blocked: a?.filterBlockedArea ?? 0.12,
    automatic: a?.altAir === "automatic",
    doorOpen: a?.doorOpenInH2O,
    ratedRpm: spec.rating.rpm,
    ratedHp: spec.rating.hp,
    ratedGross,
    ratedAir: cont ? continentalAir(spec) : ratedAir,
    ratedMap: spec.rating.map,
    starterTorque: spec.accessories.starterTorque ?? 230,
    starterFreeRpm: spec.accessories.starterFreeRpm ?? 380,
    minStartRpm: spec.ignition.minStartRpm,
    startMags: spec.ignition.startMags === "both" ? 3 : mags[spec.ignition.retardMag],
    fine: p.fineDeg,
    coarse: p.coarseDeg,
    governorMin: p.governorMinRpm,
    propType: fixed ? 0 : p.control === "fixed" ? 1 : 2,
    diameter: (p.diameterIn * 2.54) / 100,
    inertia: p.inertia,
    induced: !!p.inducedInflow,
    cpScale: p.cpScale ?? 1,
    staticCp: fixed ? p.staticCp : 0,
    unloading: fixed ? p.unloading : 0,
    rich: k.richMisfireLambda ?? 0.55,
    slipKt: k.slipKt ?? 55,
    oilSlipKt: k.oilSlipKt ?? k.slipKt ?? 55,
    thermostatF: spec.oil.thermostatF,
    bare: spec.oil.pickupQt?.[0] ?? 1.5,
    covered: spec.oil.pickupQt?.[1] ?? 3,
    leanLimit: spec.limits.leanMaxMap?.value,
    ...carb,
    carb: !!carb,
    inletPsi: carb?.inletPsi.desired,
    boostPsi: cont ? midpoint(cont.boostPsi) : (injected?.boostPsi ?? 26),
    pumpPsi: cont ? midpoint(cont.pumpPsi.rated) : (injected?.pumpPsi ?? 28),
    continental: !!cont,
    fullRichAbove: continental?.fullRichAboveInHg,
    blend: continental?.blendInHg,
    tempPctPerF: continental?.tempPctPerF,
    chargeRefC: continental?.chargeRefC,
    nozzleRatedPsid: cont?.nozzleRatedPsid,
    pumpIdle: cont ? midpoint(cont.pumpPsi.idle) : 0,
    boostMap: cont?.highBoost.mapInHg,
    boostAlt: cont?.highBoost.altFt,
    boostRpm: cont?.highBoost.belowRpm,
    titTauS: k.titTauS ?? 5,
    titCrossover: k.titCrossover ?? 0,
    titOffsetF: k.titOffsetF ?? 0,
    titGain: k.titGain ?? 1,
    titLimit: titContinuousMaxF(spec),
  });
  if (t)
    pack(data, config + layout.EngineConfig.length, layout.Turbo, {
      ...t,
      ...t.wastegate,
      ...t.controller,
      ...t.intercooler,
      ...t.leaks,
      ...t.oil,
      falloff: t.controller.gainFalloff?.perInHg ?? 0,
      startInHg: t.controller.gainFalloff?.startInHg ?? 0,
      crackInHg: t.overboost.crackInHg,
      hystInHg: t.overboost.hystInHg,
      reliefArea: t.overboost.area,
      deadCompressorArea: t.leaks.deadCompressorArea ?? 0,
      deckRated: deckRefInHg(spec),
      ...turboRef(spec, ind.ve),
    });
  spec.geometry.cylinders.forEach((cy, j) => {
    pack(data, cylinders + j * layout.Cylinder.length, layout.Cylinder, {
      fuelTrim: k.fuelTrim[j],
      coolingTrim: k.coolingTrim[j],
      left: cy.side === "L",
      topLeft: spec.ignition.topPlugMag[cy.n] === "L",
    });
  });
  cache.set(spec, data);
  return data;
}

export function engineRecord(
  spec: EngineSpec,
  s: EngineState,
  c: Controls,
  env: Environment,
  f: Failures,
  dt: number,
  thermal: number,
  ratedGross: number,
  ratedAir: number,
) {
  const data = (cache.get(spec) ?? template(spec, ratedGross, ratedAir)).slice();
  pack(data, 0, states, s);
  const tail = states.length;
  data.set(
    [
      s.accelerator?.plunger ?? s.lastThrottle,
      0,
      ...(s.turboRpm ?? [0, 0]),
      ...(s.tit ?? [0, 0]),
      ...(s.titProbeOverS ?? [s.titOverS ?? 0, s.titOverS ?? 0]),
    ],
    tail,
  );
  pack(data, input, layout.EngineInput, {
    ...c,
    ...env,
    ...f,
    dt,
    thermal,
    mags: mags[c.mags],
    highBoost: !!c.highBoost,
    seized: f.wastegateSeized === "closed" ? -1 : f.wastegateSeized === "open" ? 1 : 0,
    wastegateOil: !!f.wastegateOil,
    oilLeak: !!f.oilLeak,
    inductionLeak: !!f.inductionLeak,
    intercoolerLeaks: f.intercoolerLeak?.filter(Boolean).length ?? 0,
    exhaustLeak: !!f.exhaustLeak,
    failedL: !!f.turboInternal?.[0],
    failedR: !!f.turboInternal?.[1],
    controllerMisadjust: !!f.controllerMisadjust,
  });
  for (let j = 0; j < s.cyl.length; j++) {
    const at = pack(data, cylinders + j * layout.Cylinder.length, cylinderStates, s.cyl[j]);
    data.set([+f.plugs[j][0], +f.plugs[j][1], f.nozzle[j] ?? 0, f.intakeLeak[j] ?? 0], at);
  }
  return data;
}

export function advanceEngine(
  spec: EngineSpec,
  s: EngineState,
  c: Controls,
  env: Environment,
  f: Failures,
  dt: number,
  thermal: number,
  ratedGross: number,
  ratedAir: number,
) {
  const data = engineRecord(spec, s, c, env, f, dt, thermal, ratedGross, ratedAir);
  const tail = states.length;
  invoke(layout.Operation.engineStep, data);
  unpack(data, 0, states, s);
  if (spec.fuelSystem.kind === "carburetor") s.accelerator = { plunger: data[tail], squirt: data[tail + 1] };
  if (spec.turbo) {
    s.turboRpm = [data[tail + 2], data[tail + 3]];
    s.tit = [data[tail + 4], data[tail + 5]];
    s.titProbeOverS = [data[tail + 6], data[tail + 7]];
  }
  if (spec.calibration.leanGainMax !== undefined)
    s.leanCap = data[tail + 9] > 0 ? { work: data[tail + 8], weight: data[tail + 9] } : undefined;
  for (let j = 0; j < s.cyl.length; j++) unpack(data, cylinders + j * layout.Cylinder.length, cylinderStates, s.cyl[j]);
  return s;
}
