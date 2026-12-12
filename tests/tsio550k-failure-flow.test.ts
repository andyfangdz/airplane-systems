// vitest: isolate
/** The parallel induction paths join at the throttle body (AMM 71-60 PDF 2542). */
import { expect, test } from "vitest";
import { TSIO550K as K } from "@/engines/tsio550k/spec";
import { noFailures, step } from "@/engines/model/engine";
import { scenarioById } from "@/engines/model/scenarios";
import { inductionCal, orificeFlow } from "@/engines/model/induction";
import { atmosphere, ramPressure, INHG_PA, LB_KG, R_AIR, fToK } from "@/engines/model/atmosphere";
import * as turbo from "@/engines/model/turbo";

// Reconstruct the compressor and intercooler balances independently of the
// Rust integrator. Check each of the 30 substeps, including the transient just
// after the failure, before the turbines reach equilibrium.
function balance(left: boolean, right: boolean) {
  const x = scenarioById(K, "cruise")!.run(K),
    f = noFailures(K);
  f.turboInternal = [left, right];
  const t = K.turbo!,
    ref = turbo.turboRef(K, inductionCal(K).ve);
  const working = t.count - Number(left) - Number(right);
  const air = atmosphere(x.env.altFt, x.env.isaDevC);
  const source = ramPressure(air.p, air.t, x.env.tasKt, K.induction?.ramEta ?? 0.7);
  const dt = 1 / 120;
  let returned = 0;
  for (let n = 0; n < 30; n++) {
    const s = x.s,
      deck = s.deckInHg!,
      kelvin = s.matC! + 273.15;
    const back = orificeFlow(
      (t.leaks.deadCompressorArea ?? 0) * (t.count - working),
      deck * INHG_PA,
      kelvin,
      source * INHG_PA,
    );
    returned += back * dt;
    const exhaust = ((s.air + s.fuel) * LB_KG) / 3600;
    const tit = fToK(s.cyl.reduce((a, c) => a + c.egt, 0) / s.cyl.length);
    const rho = (deck * INHG_PA) / (R_AIR * (s.compressorOutC! + 273.15));
    const intake = (s.air * LB_KG) / 3600;
    step(K, s, x.c, x.env, f, dt);
    const flow = intake + (s.deckLossKgS ?? 0) + back;
    const power = turbo.turbinePowerW(t, exhaust, tit, s.turbineInletInHg!, air.p * 1.02, s.gate!, 0, working);
    const ratio = turbo.equilibriumPR(t, power, flow, s.inletC + 273.15);
    const perPath = working ? flow / working : flow / t.count;
    const drop = t.intercooler.dpInHgRated * (perPath / (ref.mRef / t.count)) ** 2 * (ref.rhoRef / Math.max(rho, 1e-3));
    const expected = deck + (ratio * source - drop - deck) * (1 - Math.exp(-dt / t.spoolTauS));
    expect(s.deckInHg).toBeCloseTo(expected, 10);
    const pr = Math.max(1, (s.deckInHg! + drop) / source);
    expect(s.compressorOutC).toBeCloseTo(turbo.compressorOut(t, s.inletC + 273.15, pr) - 273.15, 10);
  }
  return { x, f, source, returned };
}

test("the working intercooler passes the failed-path return flow included in compressor power (AMM 71-60)", () => {
  expect(balance(true, false).returned).toBeGreaterThan(0);
});
test.each([
  [true, false],
  [false, true],
  [false, false],
  [true, true],
])("intercooler drop uses the operating paths' rated flow for left/right failures %s/%s (AMM 71-60)", (left, right) => {
  const { x, f, source } = balance(left, right);
  if (left && right) {
    for (let i = 0; i < 800; i++) step(K, x.s, x.c, x.env, f, 0.05);
    expect(x.s.deckInHg).toBeLessThan(source);
    expect(Number.isFinite(x.s.compressorOutC)).toBe(true);
    expect(x.s.turboRpm).toEqual([0, 0]);
  }
});
