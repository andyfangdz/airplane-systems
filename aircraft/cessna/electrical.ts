import { invoke } from "@/simulation/wasm";
import { exchange, pack, unpack } from "@/simulation/records";
import { Operation, Battery, NavSupply, NavPower, Breaker } from "@/simulation/layout.generated";
/**
 * Cessna NAV III (G1000) electrical system — shared by the 172S and 182T (POH §7 "Electrical System",
 * Figure 7-7 Sheets 1–3 in both handbooks). Pure: `solveNav3(state, cfg, loads, rpm, wasOn)` → bus voltages,
 * ammeters, powered breakers and the electrical annunciation triggers.
 *
 * Topology (Fig 7-7):
 *   Main battery ─ Battery Relay (MASTER BAT) ─┬─ Starter Relay ─ Starter
 *                                              └─ Current shunt (M BATT) ─ main node
 *   Alternator ─ ACU (field via MASTER ALT + ALT FIELD breaker on the CROSSFEED BUS) ─ Alt Relay ─ main node
 *   External power ─ Ext Pwr Relay ─ battery side of the Battery Relay
 *   main node ─ feeder C/B "B" ─ ELECTRICAL BUS 1,  feeder C/B "A" ─ ELECTRICAL BUS 2   (in the J-box)
 *   BUS 1 ─diode─┐                  BUS 1 ─diode─┐
 *   BUS 2 ─diode─┴─ CROSSFEED BUS   BUS 2 ─diode─┴─ ESSENTIAL BUS ─ STDBY BATT cb ─ STBY BATT sw ─ 25 A fuse ─ standby battery
 *   BUS 1 ─ AVN 1 cb ─ AVIONICS (BUS 1) ─ AVIONICS BUS 1;  BUS 2 ─ AVN 2 cb ─ AVIONICS (BUS 2) ─ AVIONICS BUS 2
 *
 * Voltages, the alternator's low-RPM capacity, battery curves and load currents are illustrative
 * (the POH gives thresholds, not curves): 28.0 V regulated, LOW VOLTS < 24.5 V, HIGH VOLTS > 32.0 V,
 * ACU over-voltage trip ≈ 31.75 V, standby battery takes the essential bus when M BUS < 20 V.
 */

export type Nav3Bus = "E1" | "E2" | "XF" | "ESS" | "AV1" | "AV2";
export const NAV3_BUS_NAME: Record<Nav3Bus, string> = {
  E1: "ELECTRICAL BUS 1",
  E2: "ELECTRICAL BUS 2",
  XF: "CROSSFEED BUS",
  ESS: "ESSENTIAL BUS",
  AV1: "AVIONICS BUS 1",
  AV2: "AVIONICS BUS 2",
};
/** Rows for the electrical panel: [bus, name, fed from] (POH Figure 7-7). */
export const NAV3_BUSES: [Nav3Bus, string, string][] = (
  [
    ["E1", "J-box feeder C/B “B”"],
    ["E2", "J-box feeder C/B “A”"],
    ["XF", "Bus 1 and Bus 2 through diodes"],
    ["ESS", "Bus 1 and Bus 2 through diodes · standby battery (ARM)"],
    ["AV1", "Bus 1 · AVN 1 breaker · AVIONICS (BUS 1)"],
    ["AV2", "Bus 2 · AVN 2 breaker · AVIONICS (BUS 2)"],
  ] as [Nav3Bus, string][]
).map(([b, from]) => [b, NAV3_BUS_NAME[b], from]);
/** "All circuit breakers on ESSENTIAL BUS, AVIONICS BUS 1 and AVIONICS BUS 2 are capable of being opened" (POH 7-57). */
export const PULLABLE: Record<Nav3Bus, boolean> = { E1: false, E2: false, XF: false, ESS: true, AV1: true, AV2: true };

/** One panel breaker. `key` = "BUS:LABEL" (labels repeat across buses, e.g. PFD on ESS and AVN 1). */
export interface Breaker {
  bus: Nav3Bus;
  label: string;
  /** Rating (A) where a source gives it, and that source; `unverified` = not from the POH (shown as "5?"). */
  amps?: number;
  src?: string;
  unverified?: boolean;
  /** Load text from Fig 7-7 Sheet 2. */
  feeds: string;
}
export const cbKey = (b: Pick<Breaker, "bus" | "label">) => `${b.bus}:${b.label}`;

/** Breakers inside the power distribution module (J-box): bus feeders, push-to-reset. */
export const FEEDER = { E1: "PDM:FEEDER B", E2: "PDM:FEEDER A" } as const;

export type StbySw = "ARM" | "OFF" | "TEST";
export interface Nav3Elec {
  /** MASTER switch halves (ALT can't be ON without BAT: enforce in the UI) and AVIONICS BUS 1 / BUS 2. */
  bat: boolean;
  alt: boolean;
  avn1: boolean;
  avn2: boolean;
  stby: StbySw;
  /** Ground power plugged in (28 V regulated). */
  ext: boolean;
  /** Breakers that are out (pulled or tripped), by key. */
  cb: Record<string, boolean>;
  /** State of charge 0..1 (updated by the airplane's tick). */
  socMain: number;
  socStby: number;
  fail: {
    /** Alternator produces nothing (belt / brushes / diode). */
    alt: boolean;
    /** Regulator runaway: alternator output climbs above 32 V. */
    ov: boolean;
    /** ACU over-voltage sensor inoperative (so `ov` is not tripped automatically → HIGH VOLTS). */
    ovSense: boolean;
    /** Main battery failed (open). */
    bat: boolean;
    /**
     * Standby battery weak / cold: the TEST lamp stays out and BUS E reads below 24 V on it (the cold-weather NOTE, 2007
     * GFC 700 POHs: C172S 4-47, C182T 4-45), and it lasts much less (see `stbyAhOf`).
     */
    stby: boolean;
  };
}

export const nav3Init = (p: Partial<Nav3Elec> = {}): Nav3Elec => ({
  bat: true,
  alt: true,
  avn1: true,
  avn2: true,
  stby: "ARM",
  ext: false,
  cb: {},
  socMain: 0.92,
  socStby: 1,
  fail: { alt: false, ov: false, ovSense: false, bat: false, stby: false },
  ...p,
});

export interface Nav3Cfg {
  /** Alternator rating (A): 60 standard, 95 optional on the 182T. */
  altAmps: number;
  /** Main and standby battery capacity (Ah) used for the depletion clock. */
  mainAh: number;
  stbyAh: number;
  breakers: Breaker[];
}

export interface Nav3Solution {
  v: Record<Nav3Bus, number>;
  /** J-box main node (LOW VOLTS sensing point), and the EIS readouts. null = measuring breaker out (no reading). */
  node: number;
  mBus: number | null;
  eBus: number | null;
  /** Ammeters (A): main battery (+ charge), standby battery (+ charge), alternator output, total bus load. */
  mBatt: number;
  sBatt: number;
  altAmps: number;
  load: number;
  altOn: boolean;
  stbyOnline: boolean;
  /** STBY BATT TEST: green lamp stays lit (battery healthy). */
  testLamp: boolean;
  lowVolts: boolean;
  highVolts: boolean;
  /** ACU over-voltage sensor fires: the airplane's tick opens the ALT FIELD breaker. */
  acuTrip: boolean;
  /** Breaker key → breaker in and its bus powered. */
  on: Record<string, boolean>;
  /** Breaker key → current drawn (A). */
  amps: Record<string, number>;
}

/** Main battery terminal voltage under light load vs state of charge (illustrative lead-acid curve): it collapses toward 0 V
 *  as the battery goes flat, so a dead battery drops the loads instead of holding the buses up forever. */
export const vMain = (soc: number) =>
  soc > 0.1 ? 23.0 + 2.2 * ((soc - 0.1) / 0.9) : 23.0 * Math.sqrt(Math.max(0, soc) / 0.1);
/** Standby battery voltage: ~25 V full, 20 V = "little or no capacity remaining" (POH 7-51). */
export const vStby = (soc: number) => (soc <= 0.002 ? 0 : 20.4 + 4.7 * Math.pow(soc, 0.35));
/** Usable standby-battery capacity (Ah): a weak / cold battery is modelled with a quarter of it (illustrative, not in the POH). */
export const stbyAhOf = (e: Nav3Elec, cfg: Nav3Cfg) => cfg.stbyAh * (e.fail.stby ? 0.25 : 1);
const buses: Record<Nav3Bus, number> = { E1: 0, E2: 1, XF: 2, ESS: 3, AV1: 4, AV2: 5 };
/**
 * Solve the network. `loads` gives each breaker's demand (A) when powered (0 = switched off);
 * `rpm` sets the alternator's capacity (it can't hold 28 V at low RPM with a high load — POH 3-19). `wasOn`: the alternator was
 * on line in the previous solution (it then feeds its own field, see below).
 */
export function solveNav3(
  e: Nav3Elec,
  cfg: Nav3Cfg,
  loads: Record<string, number>,
  rpm: number,
  wasOn = false,
): Nav3Solution {
  const closed = (name: string) => !e.cb[name];
  const supply = {
    rpm,
    wasOn,
    altAmps: cfg.altAmps,
    socMain: e.socMain,
    socStby: e.socStby,
    bat: e.bat,
    ext: e.ext,
    alt: e.alt,
    batFail: e.fail.bat,
    altFail: e.fail.alt,
    ov: e.fail.ov,
    ovSense: e.fail.ovSense,
    weak: e.fail.stby,
    test: e.stby === "TEST",
    arm: e.stby === "ARM" && closed("ESS:STDBY BATT"),
    e1: closed(FEEDER.E1),
    e2: closed(FEEDER.E2),
    av1: e.avn1 && closed("E1:AVN 1"),
    av2: e.avn2 && closed("E2:AVN 2"),
    field: closed("XF:ALT FIELD"),
  } satisfies Record<(typeof NavSupply)[number], number | boolean>;
  const power = {
    E1: 0,
    E2: 0,
    XF: 0,
    ESS: 0,
    AV1: 0,
    AV2: 0,
    node: 0,
    mBatt: 0,
    sBatt: 0,
    altAmps: 0,
    load: 0,
    altOn: false,
    stbyOnline: false,
    testLamp: false,
    lowVolts: false,
    highVolts: false,
    acuTrip: false,
  };
  const offset = NavPower.length + NavSupply.length;
  const data = new Float64Array(offset + cfg.breakers.length * Breaker.length);
  pack(data, NavPower.length, NavSupply, supply);
  let cursor = offset;
  for (const breaker of cfg.breakers) {
    const key = cbKey(breaker);
    cursor = pack(data, cursor, Breaker, {
      bus: buses[breaker.bus],
      closed: closed(key),
      load: loads[key] ?? 0,
      powered: 0,
    });
  }
  invoke(Operation.networkNav, data);
  unpack(data, 0, NavPower, power);
  const { E1, E2, XF, ESS, AV1, AV2, ...readings } = power;
  const on: Record<string, boolean> = {},
    amps: Record<string, number> = {};
  cursor = offset + Breaker.indexOf("powered");
  for (const breaker of cfg.breakers) {
    const key = cbKey(breaker);
    on[key] = !!data[cursor];
    amps[key] = on[key] ? (loads[key] ?? 0) : 0;
    cursor += Breaker.length;
  }
  return {
    ...readings,
    v: { E1, E2, XF, ESS, AV1, AV2 },
    mBus: closed("XF:WARN") ? XF : null,
    eBus: closed("ESS:NAV 1 ENG") ? ESS : null,
    on,
    amps,
  };
}

/** Advance both batteries' state of charge by `dtMin` minutes using the solved ammeter readings. */
export function stepNav3Soc(e: Nav3Elec, cfg: Nav3Cfg, E: Pick<Nav3Solution, "mBatt" | "sBatt">, dtMin: number) {
  const b = {
    socMain: e.socMain,
    socStby: e.socStby,
    mBatt: E.mBatt,
    sBatt: E.sBatt,
    mainAh: cfg.mainAh,
    stbyAh: stbyAhOf(e, cfg),
    minutes: dtMin,
  };
  exchange(Operation.aircraftBattery, [[Battery, b]]);
  return { socMain: b.socMain, socStby: b.socStby };
}

/** EIS ELECTRICAL colours (POH 7-53/7-54): volts red > 32.0 or < 24.5; M BATT white > −1.5 A; S BATT amber when negative. */
/** Ammeter text with a sign: +3.2 / −1.5. */
export const amp = (a: number) => (a > 0 ? "+" : "") + a.toFixed(1);
export const voltsAlert = (v: number | null) => (v == null ? null : v > 32 || v < 24.5 ? ("warning" as const) : null);
export const mBattAlert = (a: number) => (a < -1.5 ? ("caution" as const) : null);
export const sBattAlert = (a: number) => (a < 0 ? ("caution" as const) : null);
