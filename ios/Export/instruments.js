// Adapt the same key handlers and indicated values the web panels use. No independent
// flight model or duplicate autopilot state. SwiftUI draws the abbreviated instruments.
import { studyFlight as sr20Flight } from "@/aircraft/sr20/displays";
import { studyFlight as sr22Flight } from "@/aircraft/sr22t/displays";
import { AFCS_CFG as c172 } from "@/aircraft/c172s/model";
import { AFCS_CFG as da40 } from "@/aircraft/da40/model";
import { indicated as c172Air } from "@/aircraft/c172s/displays";
import { indicated as c182Air } from "@/aircraft/c182t/indications";
import { indicated as da40Air } from "@/aircraft/da40/displays";
import { kapView } from "@/aircraft/c182t/step";
import { gfc700Key, gfc700Fail } from "@/lib/avionics/gfc700";
import { kap140Key, kap140Fail, kap140Phase } from "@/lib/avionics/kap140";
import { NAV3_BUSES } from "@/aircraft/cessna/electrical";
import { BUSES as sr20 } from "@/aircraft/sr20/model";
import { busTable } from "@/aircraft/sr22t/model";
import { BUSES as diamond } from "@/aircraft/da40/model";

export function distribution(id, s, E) {
  const rows = E.v
    ? NAV3_BUSES
    : id === "sr20"
      ? sr20
      : id === "da40"
        ? diamond
        : id === "sr22t"
          ? busTable(s.equip)
          : [];
  return rows.map(([key, name, source]) => ({ name, source, volts: (E.v ?? E)[key] }));
}

export function instruments(id, system, s, E, live, ui) {
  if (!["avionics", "autopilot"].includes(system)) return;
  const cirrus = { sr20: sr20Flight, sr22t: sr22Flight }[id];
  const displays = { powered: E.pfd || E.mfd, pfd: E.pfd, mfd: E.mfd };
  if (system === "avionics") displays.distribution = distribution(id, s, E);
  if (cirrus) {
    const f = cirrus(s, E);
    ui.flight = {
      ...displays,
      pitch: f.fail?.att ? null : f.pitch,
      bank: f.fail?.att ? null : f.roll,
      heading: f.fail?.hdg ? null : f.hdg,
      airspeed: f.fail?.air || live.capsT >= 0 ? null : f.ias,
      altitude: f.fail?.air ? null : f.alt,
      verticalSpeed: f.fail?.air ? null : f.vs,
    };
    return;
  }
  const { fs, afcs, kap } = live;
  const indicated = { c172s: c172Air, c182t: c182Air, da40: da40Air }[id];
  if (!indicated) return;
  const { ias, alt, vs = fs.vs } = indicated(s, fs, live);
  ui.flight = {
    ...displays,
    pitch: E.ahrs ? fs.pitch : null,
    bank: E.ahrs ? fs.roll : null,
    heading: E.ahrs ? fs.hdg : null,
    airspeed: E.adc ? ias : null,
    altitude: E.adc ? alt : null,
    verticalSpeed: E.adc ? vs : null,
  };
  if (system !== "autopilot") return;
  const cfg = id === "da40" ? da40 : c172;
  const ap = kap ?? afcs;
  const group = kap ? "KAP 140" : "GFC 700";
  const phase = kap ? kap140Phase(kap, fs.t).ph : afcs.pft;
  ui.read(group, phase);
  ui.read("Autopilot", ap.ap);
  if (afcs) ui.read("Flight director", afcs.fd);
  if (ap.ap || afcs?.fd) {
    ui.read("Active", ap.lat + " · " + ap.vert);
    const armed = [ap.latArm, ...(kap ? [kap.altArm && "ALT", kap.gsArm && "GS"] : afcs.vertArm)].filter(Boolean);
    if (armed.length) ui.read("Armed", armed.join(" · "));
  }
  if (kap && kap.powered) ui.read("KAP preselect", kap.selAlt, " ft");
  const keys = kap
    ? [
        "AP",
        "HDG",
        "NAV",
        "APR",
        "REV",
        "ALT",
        "UP",
        "DN",
        "ARM",
        "BARO",
        "INNER_DEC",
        "INNER_INC",
        "OUTER_DEC",
        "OUTER_INC",
        "DISC",
      ]
    : [
        "AP",
        "FD",
        "HDG",
        "NAV",
        "APR",
        ...(cfg.bcKey ? ["BC"] : []),
        "ALT",
        "VS",
        "FLC",
        "NOSE_UP",
        "NOSE_DN",
        "GA",
        "AP_DISC",
      ];
  for (const key of keys) {
    ui.action(
      "ap:" + key,
      key.replaceAll("_", " "),
      () => {
        if (kap) live.kap = kap140Key(live.kap, key, kapView(s, E, live.fs, live));
        else live.afcs = gfc700Key(live.afcs, key, live.fs, cfg);
      },
      group,
    );
  }
  for (const [key, label, max, step] of [
    ["hdgBug", "Heading bug (°)", 359, 1],
    ["crs", "Course (°)", 359, 1],
    ["selAlt", "G1000 altitude (ft)", 25000, 100],
  ]) {
    ui.control(
      "fs:" + key,
      label,
      fs[key],
      (v) => {
        live.fs = { ...live.fs, [key]: Math.round(v / step) * step };
      },
      { max },
      "Flight instruments",
    );
  }
  const fault = id === "da40" ? live.afcsUser : ap.fail;
  for (const [key, label] of [
    [kap ? "p" : "pitch", "Pitch servo"],
    [kap ? "r" : "roll", "Roll servo"],
    ["trim", "Pitch trim"],
  ]) {
    ui.control(
      "apFail:" + key,
      label,
      !!fault[key],
      (v) => {
        const next = { ...fault, [key]: v };
        if (kap) live.kap = kap140Fail(live.kap, next, live.fs.t);
        else if (id === "da40") live.afcsUser = next;
        else live.afcs = gfc700Fail(live.afcs, next, live.fs.t);
      },
      undefined,
      "Failures",
    );
  }
}
