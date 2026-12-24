/**
 * SR20 G6 flight picture against POH 11934-005 Section 5 (`aircraft/sr20/flight.ts`): cruise 5-32/5-33, climb 5-29 and
 * 5-38, glide 3-16, fuel flow 4-15, stall 5-17, FLAPS OVERSPEED 3A-19; and what the displays make of it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { flight, drawStandby, eisGauges, pctPower } from "@/aircraft/sr20/displays";
import {
  CANOPY_VS,
  airflowPower,
  climbRate,
  enginePower,
  fullThrottleMap,
  greenArcTop,
  isaTemp,
  levelKias,
  stallKias,
  tasFrom,
  toKcas,
} from "@/aircraft/sr20/flight";
import { casMessages, initialLive, initialSim, live, mapInHg, powerNow, solve, type Sim } from "@/aircraft/sr20/model";
import { createSR20Simulation } from "@/aircraft/sr20/simulation";
import { patched } from "./helpers";

const DT = 1 / 60;
type Run = ReturnType<typeof createSR20Simulation>;
const run = (r: Run, seconds: number) => {
  for (let i = 0; i < seconds / DT; i++) r.step(DT);
};
/** A fresh simulation in the default cruise, changed by `edit` and run for `seconds`. */
const flown = (seconds: number, edit: (d: Sim) => void = () => {}) => {
  const r = createSR20Simulation();
  r.store.getState().update(edit);
  run(r, seconds);
  return r;
};
const alerts = (r: Run) => casMessages(r.store.getState().s, r.store.getState().E).map(([, t]) => t);

/** Cruise rows at 2,600 lb, POH 5-32 and 5-33: pressure altitude, RPM, MAP, °C from ISA, % power, KTAS. */
const CRUISE: [number, number, number, number, number, number][] = [
  [2000, 2700, 27.1, 0, 90, 156],
  [2000, 2500, 19.4, 0, 50, 121],
  [4000, 2700, 25.2, 0, 84, 155],
  [4000, 2500, 25.2, -30, 80, 147],
  [4000, 2500, 24.1, 0, 72, 146],
  [4000, 2500, 21.9, 30, 60, 139],
  [8000, 2500, 21.6, 0, 66, 146],
  [8000, 2500, 17.2, 0, 48, 124],
  [12000, 2500, 18.5, 0, 57, 141],
  [14000, 2700, 17.1, 0, 57, 144],
];

describe("SR20 performance against the POH Section 5 tables", () => {
  it.each(CRUISE)("cruise at %s ft, %s RPM, %s inHg, ISA %s: %s%% and %s KTAS", (alt, rpm, map, dev, pct, ktas) => {
    const oat = isaTemp(alt) + dev,
      power = airflowPower(map, rpm, alt, oat);
    expect(Math.abs(power - pct)).toBeLessThan(1.6);
    const kias = levelKias({ pct: power, alt, oat, flap: 0 })!;
    expect(Math.abs(tasFrom(kias, alt, oat, 0) - ktas)).toBeLessThan(3);
  });

  it("full throttle reaches the highest manifold pressure in the cruise table at each altitude", () => {
    for (const [alt, map] of [
      [2000, 27.1],
      [4000, 25.2],
      [8000, 21.6],
      [14000, 17.1],
    ])
      expect(Math.abs(fullThrottleMap(alt) - map), `${alt} ft`).toBeLessThan(0.1);
  });

  it.each([
    [0, 97, 1160],
    [4000, 95, 893],
    [8000, 94, 627],
    [12000, 92, 362],
  ])("climbs at full throttle from %s ft at %s KIAS at about %s fpm (5-29, 2,600 lb, ISA)", (alt, kias, fpm) => {
    const oat = isaTemp(alt),
      pct = airflowPower(fullThrottleMap(alt), 2700, alt, oat);
    expect(Math.abs(climbRate(kias, { pct, alt, oat, flap: 0 }) - fpm)).toBeLessThan(90);
  });

  it("climbs with full flaps at 78 KIAS as the balked landing table says (5-38, 2,600 lb, ISA)", () => {
    for (const [alt, fpm] of [
      [0, 974],
      [4000, 688],
      [8000, 402],
    ]) {
      const oat = isaTemp(alt),
        pct = airflowPower(fullThrottleMap(alt), 2700, alt, oat);
      expect(Math.abs(climbRate(78, { pct, alt, oat, flap: 1 }) - fpm), `${alt} ft`).toBeLessThan(60);
    }
  });

  it("glides 9:1 at 92 KIAS with the engine stopped (3-16)", () => {
    const c = { pct: 0, alt: 4000, oat: isaTemp(4000), flap: 0 },
      feetPerMinute = tasFrom(92, c.alt, c.oat, 0) * 101.27;
    expect(feetPerMinute / -climbRate(92, c)).toBeCloseTo(9, 0);
  });

  it("converts KIAS to KCAS with the calibration table (5-11)", () => {
    expect(toKcas(60, 0)).toBe(57);
    expect(toKcas(140, 0)).toBe(142);
    expect(toKcas(90, 0.5)).toBe(91);
    expect(toKcas(100, 1)).toBe(99);
  });

  it("stalls slower with flaps, and faster in a bank (5-17, scaled from 3,150 to 2,600 lb)", () => {
    const scale = Math.sqrt(2600 / 3150);
    expect(stallKias(0)).toBeCloseTo(71 * scale);
    expect(stallKias(1)).toBeCloseTo(62 * scale);
    expect(Math.abs(stallKias(0, 60) / scale - 98)).toBeLessThan(3);
  });
});

describe("SR20 fuel flow and mixture", () => {
  it("meters the maximum-power fuel flow at full throttle and full rich (4-15)", () => {
    for (const [alt, gph] of [
      [0, 20],
      [4000, 18],
    ]) {
      expect(greenArcTop(alt)).toBe(gph);
      const eng = { running: true, mix: 1 };
      const { ff } = enginePower(eng, fullThrottleMap(alt), 2700, alt, isaTemp(alt));
      expect(Math.abs(ff - gph), `${alt} ft`).toBeLessThan(1);
    }
    // above 5,000 ft full rich is richer than the target, so the pilot leans to the top of the green arc
    const high = enginePower({ running: true, mix: 1 }, fullThrottleMap(8000), 2700, 8000, isaTemp(8000));
    expect(high.ff).toBeGreaterThan(greenArcTop(8000));
  });

  it("leaning first saves fuel at the same power, then costs power", () => {
    const at = (mix: number) => powerNow(patched(initialSim, { eng: { mix } }), 2500, 4500);
    expect(at(0.7).ff).toBeLessThan(at(0.85).ff);
    expect(at(0.7).pct).toBeCloseTo(at(0.85).pct);
    expect(at(0.3).pct).toBeLessThan(at(0.7).pct - 10);
    expect(at(0.06).pct).toBeLessThan(5);
  });

  it("burns the selected tank only, at the indicated flow", () => {
    const r = flown(600),
      { fuel } = r.store.getState().s,
      ff = powerNow(r.store.getState().s, r.live.rpm, r.live.fs.alt).ff;
    expect(fuel.qR).toBe(initialSim.fuel.qR);
    expect(initialSim.fuel.qL - fuel.qL).toBeCloseTo(ff / 6, 0);
    expect(fuel.qL).toBeLessThan(initialSim.fuel.qL - 2);
  });
});

describe("SR20 flight state", () => {
  it("cruises level by default at the speed its power gives, and stays there", () => {
    const r = flown(120),
      f = r.live.fs;
    expect(f.alt).toBeCloseTo(4500, 0);
    expect(Math.abs(f.ias - initialLive().fs.ias)).toBeLessThan(0.5);
    // about 70% at 4,500 ft: 5-32 gives 142 KTAS at 67% and 146 at 72% at 4,000 ft
    expect(tasFrom(f.ias, f.alt, f.oat, 0)).toBeGreaterThan(142);
    expect(tasFrom(f.ias, f.alt, f.oat, 0)).toBeLessThan(148);
  });

  it("speeds up and slows down with the power lever while level", () => {
    const level = flown(120).live.fs.ias;
    expect(flown(120, (d) => void (d.eng.lever = 1)).live.fs.ias).toBeGreaterThan(level + 5);
    const slow = flown(120, (d) => void (d.eng.lever = 0.4)).live.fs;
    expect(slow.ias).toBeLessThan(level - 5);
    expect(slow.alt).toBeCloseTo(4500, 0);
  });

  it("with the engine stopped, slows to best glide, descends at it and stops on the ground", () => {
    const r = flown(60, (d) => void (d.eng.key = "OFF"));
    expect(r.live.fs.ias).toBeCloseTo(92, 0);
    expect(r.live.fs.vs).toBeLessThan(-900);
    run(r, 300);
    expect(r.live.fs).toMatchObject({ onGround: true, alt: 0, vs: 0, ias: 0 });
  });

  it("levels off again when power comes back", () => {
    const r = flown(60, (d) => void (d.eng.lever = 0)),
      low = r.live.fs.alt;
    expect(low).toBeLessThan(4300);
    r.store.getState().update((d) => void (d.eng.lever = 0.72));
    run(r, 90);
    expect(r.live.fs.vs).toBeCloseTo(0, 0);
    expect(r.live.fs.alt).toBeGreaterThan(low - 200);
  });

  it("follows the yoke: pulling climbs and slows, rolling turns", () => {
    const up = flown(10, (d) => void (d.ctrl.pitch = 0.5)).live.fs;
    expect(up.alt).toBeGreaterThan(4550);
    expect(up.ias).toBeLessThan(initialLive().fs.ias);
    const turn = flown(20, (d) => void (d.ctrl.roll = 0.5)).live.fs;
    expect(turn.roll).toBeCloseTo(15, 0);
    expect(turn.hdg).toBeGreaterThan(10);
    expect(turn.hdg).toBeLessThan(90);
  });

  it("STALL posts about 5 knots before the stall as the airplane slows, not while it is still fast (7-69)", () => {
    const r = flown(5, (d) => void (d.stall.aoa = 15));
    expect(alerts(r)).not.toContain("STALL");
    run(r, 40);
    expect(r.live.fs.ias).toBeLessThan(stallKias(0) + 5.1);
    expect(r.live.fs.ias).toBeGreaterThan(stallKias(0));
    expect(alerts(r)).toContain("STALL");
    r.store.getState().update((d) => void (d.stall.aoa = null));
    run(r, 60);
    expect(alerts(r)).not.toContain("STALL");
  });

  it("holds the picture until the canopy fills, then descends at the POH's upper figure (7-99)", () => {
    const r = createSR20Simulation();
    r.dispatch({ type: "caps", playing: true });
    run(r, 1.5);
    expect(r.live.fs.alt).toBe(4500);
    run(r, 30);
    expect(r.live.fs.vs).toBeCloseTo(CANOPY_VS, 0);
    r.dispatch({ type: "caps", playing: false });
    run(r, 30);
    expect(r.live.fs.ias).toBeGreaterThan(125);
  });

  it("starts from the ground or from cruise on command, keeping the fuel aboard", () => {
    const r = flown(300);
    const { qL } = r.store.getState().s.fuel;
    r.dispatch({ type: "scenario", name: "ground" });
    run(r, 10);
    expect(r.live.fs).toMatchObject({ onGround: true, alt: 0, ias: 0 });
    expect(r.store.getState().s.eng.running).toBe(true);
    r.dispatch({ type: "scenario", name: "cruise" });
    expect(r.live.fs).toEqual(initialLive().fs);
    expect(Math.abs(r.store.getState().s.fuel.qL - qL)).toBeLessThan(0.1);
  });
});

describe("SR20 FLAPS OVERSPEED (3A-19)", () => {
  it("posts after 5 seconds above 115 KIAS at 100% and clears once slower", () => {
    const r = createSR20Simulation();
    r.store.getState().update((d) => void (d.flaps.cmd = 100));
    while (r.live.flapAng < 31.99) r.step(DT);
    expect(r.live.fs.ias).toBeGreaterThan(115);
    expect(alerts(r)).not.toContain("FLAPS OVERSPEED");
    run(r, 5.5);
    expect(alerts(r)).toContain("FLAPS OVERSPEED");
    run(r, 60);
    expect(r.live.fs.ias).toBeLessThan(115);
    expect(alerts(r)).not.toContain("FLAPS OVERSPEED");
  });

  it("does not post at 50% in cruise, which is below 155 KIAS", () => {
    const r = createSR20Simulation();
    r.store.getState().update((d) => void (d.flaps.cmd = 50));
    for (let i = 0; i < 40; i++) {
      run(r, 1);
      expect(alerts(r)).not.toContain("FLAPS OVERSPEED");
    }
  });
});

describe("SR20 displays show the flight state", () => {
  afterEach(() => void Object.assign(live, initialLive()));
  const show = (r: Run) => {
    Object.assign(live, structuredClone(r.live));
    const { s, E } = r.store.getState();
    return { f: flight(s, E), gauges: eisGauges(s, E), pct: pctPower(s, E) };
  };

  it("airspeed and altitude move with the engine stopped", () => {
    const cruise = show(createSR20Simulation()).f,
      glide = show(flown(60, (d) => void (d.eng.key = "OFF"))).f;
    expect(glide.ias).toBeLessThan(cruise.ias - 30);
    expect(glide.alt).toBeLessThan(cruise.alt - 500);
    expect(glide.vs).toBeLessThan(-900);
  });

  it("manifold pressure and percent power top out at what the altitude allows", () => {
    const full = patched(initialSim, { eng: { lever: 1, mix: 1 } });
    expect(mapInHg(full, 2700, 4000)).toBeCloseTo(25.2, 1);
    expect(powerNow(full, 2700, 4000).pct).toBeGreaterThan(80);
    expect(powerNow(full, 2700, 4000).pct).toBeLessThan(88);
  });

  it("the fuel-flow gauge runs 0–30 GPH with its green arc ending at the altitude's target (7-44, 4-15)", () => {
    const ff = show(createSR20Simulation()).gauges.find((g) => g.key === "fuel")!.side!;
    expect(ff.max).toBe(30);
    expect(ff.bands![0][1]).toBeCloseTo(17.75);
  });

  it("the airspeed shows dashes under the canopy, and engine data goes with ENGINE INSTR", () => {
    const r = createSR20Simulation();
    r.dispatch({ type: "caps", playing: true });
    run(r, 3);
    expect(show(r).f).toMatchObject({ ias: 0, tas: 0, gs: 0 });
    const s = patched(initialSim, { cb: { "ENGINE INSTR": true } });
    expect(pctPower(s, solve(s))).toBeNull();
  });

  it("the standby reads the same airspeed and altitude as the PFD", () => {
    const { f } = show(flown(30, (d) => void (d.eng.key = "OFF")));
    const text: string[] = [];
    const ctx = new Proxy({} as CanvasRenderingContext2D, {
      get: (_, k) => (k === "fillText" ? (t: string) => text.push(t) : () => {}),
      set: () => true,
    });
    drawStandby(ctx, 420, 180);
    expect(text).toContain(String(Math.round(f.ias)));
    expect(text).toContain(String(Math.round(f.alt / 10) * 10));
  });
});
