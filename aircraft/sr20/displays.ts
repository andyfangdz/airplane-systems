/**
 * Live Perspective+ displays for the SR20 G6: PFD, MFD (Engine Strip + map) and reversionary mode drawn with the shared
 * Garmin renderer (lib/avionics/g1000, Perspective+ style), plus the MD302 standby (lib/avionics/md302.ts).
 *
 * Airspeed, altitude, attitude and heading come from the flight state in `live.fs` (flight.ts), engine readings from the engine
 * controls at that altitude, and electrical readings from the electrical solution. There is no autopilot sim.
 */
import { type FlightData, type Gauge, type PfdData, type SpeedBands } from "@/lib/avionics/g1000";
import { f0, f1, gauge, sgn } from "@/lib/avionics/g1000/gauges";
import { drawMd302 } from "@/lib/avionics/md302";
import { flightData } from "@/lib/avionics/flight";
import { perspectiveData, perspectiveScreen, pw, radioData } from "../cirrus/displays";
import { greenArcTop, tasFrom } from "./flight";
import { CANOPY_T, casMessages, live, mapInHg, powerNow, type Elec, type Sim } from "./model";

export { drawOff } from "@/lib/canvas";

type Ctx = CanvasRenderingContext2D;

/**
 * Airspeed tape, POH 2-5 markings: white 62–110, green 71–164, yellow 164–201, red line 201 KIAS. Cyan references:
 * Vr 71 (short-field rotation, 4-16), Vx 81 (best angle, 50% flaps, 4-22), Vy 96 (sea level, 4-3), best glide 100 KIAS (3,150 lb, 3-8).
 */
export const SPEEDS: SpeedBands = {
  white: [62, 110],
  green: [71, 164],
  yellow: [164, 201],
  red: 201,
  vr: 71,
  vx: 81,
  vy: 96,
  vg: 100,
};

/** Indicated airspeed and altitude, as both the PFD and the standby show them. Dashes for airspeed once the canopy fills. */
const airData = (l: typeof live = live) => ({
  ias: l.capsT >= CANOPY_T ? 0 : l.fs.ias,
  alt: l.fs.alt,
});

/** What the PFD shows, from the live values or a panel's snapshot of them. */
export function flight(s: Sim, E: Elec, l: typeof live = live): FlightData {
  const fs = l.fs,
    air = airData(l),
    tas = air.ias && tasFrom(fs.ias, fs.alt, fs.oat, l.flapAng / 32),
    radios = radioData(s, E);
  return flightData(fs, {
    ...radios,
    xpdrMode: fs.onGround && radios.xpdrMode === "ALT" ? "GND" : radios.xpdrMode,
    ...air,
    tas,
    gs: tas,
    ...(fs.onGround || !air.ias ? { turnRate: 0 } : {}),
    // ADAHRS 1 (ESS BUS 1) or 2 (MAIN BUS 2) feeds attitude, heading and air data; with both lost they show red X's
    fail: E.ahrs1 || E.ahrs2 ? undefined : { att: true, air: true, hdg: true },
  });
}

/**
 * Percent power from manifold pressure, RPM, altitude, outside air temperature and fuel flow, the inputs the airplane uses
 * (POH 7-38), fitted to the POH 5-32 cruise table (flight.ts). Null without ENGINE INSTR power, like the rest of the engine data.
 */
export const pctPower = (s: Sim, E: Elec, sample = live) => (E.eisPwr ? powerNow(s, sample.rpm, sample.fs.alt).pct : null);

// No AFCS status: the model has no autopilot sim, and with the flight director off the Perspective+ AFCS row is blank (PG Fig 2-1).
const pfdData = (s: Sim, E: Elec, sample = live): PfdData => ({
  f: flight(s, E, sample),
  speeds: SPEEDS,
  alerts: casMessages(s, E),
  pctPower: pctPower(s, E, sample),
  style: "perspective",
});

/**
 * Engine Strip (PG 190-02183-03 Fig 3-2; markings POH 2-9, 2-10), top to bottom, for what the model has: % Pwr
 * (see pctPower), RPM and Man "Hg as digital rows, fuel quantity L/R with fuel flow beside it, Batt 1 A and Ess Bus V.
 * Fuel flow runs 0–30 GPH (POH 7-44) with the top of its green arc at the
 * POH 4-15 full-throttle target for the altitude; the cyan target pointer isn't drawn. GAL Used, oil, CHT and EGT aren't simulated and are left off. Main-bus volts and alternator amps are on
 * the ENGINE page, not the strip (POH 7-53), so they aren't drawn here (the Electrical panel shows them). Everything comes
 * through the Engine Airframe Unit (POH 7-33, 7-42, 7-53), so every item shows a red X when it loses ENGINE INSTR power.
 */
export function eisGauges(s: Sim, E: Elec, sample = live): Gauge[] {
  const ok = E.eisPwr,
    v = (x: number) => (ok ? x : null);
  const rpm = Math.round(sample.rpm / 10) * 10;
  // fuel quantity: float sensors on the FUEL QTY breaker (MAIN BUS 1); red 0, yellow 0–10, green 10–28 gal (each tank's
  // pointer takes its band's colour); fuel flow beside it
  const fq = ok && pw(s, E, "main1", "FUEL QTY");
  const { ff } = powerNow(s, sample.rpm, sample.fs.alt);
  const fuel: Gauge = {
    key: "fuel",
    label: "GAL",
    style: "tanks",
    min: 0,
    max: 28,
    bands: [
      [0, 0.5, "red"],
      [0.5, 10, "yellow"],
      [10, 28, "green"],
    ],
    value: fq ? s.fuel.qL : null,
    value2: fq ? s.fuel.qR : null,
    side: gauge("ff", "FFlow GPH", "bar", 0, 30, [[0, greenArcTop(sample.fs.alt), "green"]], v(ff), f1),
  };
  const pct = pctPower(s, E, sample);
  return [
    gauge("pwr", "% Pwr", "dial", 0, 100, [[0, 100, "green"]], pct == null ? null : Math.round(pct), f0),
    // RPM warning above 2,730 (POH 2-9 note a; the sim never gets there)
    {
      ...gauge(
        "rpm",
        "RPM",
        "text",
        0,
        3000,
        [
          [500, 2700, "green"],
          [2700, 3000, "red"],
        ],
        v(rpm),
        f0,
      ),
      alert: ok && rpm > 2730 ? "warning" : null,
    },
    gauge("map", 'Man "Hg', "text", 10, 35, [[15, 29.5, "green"]], v(mapInHg(s, sample.rpm, sample.fs.alt)), f1),
    fuel,
    gauge(
      "b1",
      "Batt 1 A",
      "text",
      -59,
      59,
      [
        [-59, -5, "yellow"],
        [-4, 59, "green"],
      ],
      v(E.b1),
      sgn,
    ),
    gauge(
      "ess",
      "Ess Bus V",
      "text",
      0,
      36,
      [
        [0, 24.4, "red"],
        [24.5, 32, "green"],
        [32, 36, "red"],
      ],
      v(E.ess1),
      f1,
    ),
  ];
}

export { mfdReversion, pfdReversion } from "../cirrus/displays";
export const mfdData = perspectiveData(pfdData, eisGauges);
export const drawPfdScreen = /* @__PURE__ */ perspectiveScreen(mfdData, pfdData);
export const drawMfdScreen = /* @__PURE__ */ perspectiveScreen(mfdData);

/**
 * MD302 standby (lib/avionics/md302.ts): attitude, airspeed and altitude from the flight state, and the BARO box
 * follows the Garmin baro (POH 7-21). Colour bars from the POH 2-5 markings: green 71–164, yellow 164–201, red from 201,
 * white flap range 62–110.
 */
export function drawStandby(ctx: Ctx, W: number, H: number) {
  const { ias, alt } = airData();
  drawMd302(ctx, W, H, {
    roll: live.fs.roll,
    pitch: live.fs.pitch,
    ias: Math.round(ias),
    alt: Math.round(alt / 10) * 10,
    baro: live.fs.baro,
    bands: { white: SPEEDS.white!, green: SPEEDS.green!, yellow: SPEEDS.yellow!, red: SPEEDS.red! },
  });
}
