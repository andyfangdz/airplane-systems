// Build display inputs from this window's runtime, using the same aircraft
// definitions as the web. The native renderer consumes the data in Rust.
import { mfdData as sr20Data } from "@/aircraft/sr20/displays";
import { mfdData as sr22tData } from "@/aircraft/sr22t/displays";
import { mfdData as c172sData } from "@/aircraft/c172s/displays";
import { mfdData as c182tData } from "@/aircraft/c182t/displays";
import { mfdData as da40Data } from "@/aircraft/da40/displays";
import { pfdData, pitchOf } from "@/components/engine/pitot-static/dials";
import { displayJSON } from "@/lib/avionics/g1000/inputs";
import { navReceiverValid } from "@/lib/avionics/flight";
import { AFCS_CFG as c172 } from "@/aircraft/c172s/model";
import { AFCS_CFG as da40 } from "@/aircraft/da40/model";
import { kapView } from "@/aircraft/c182t/step";
import { gfc700Key, gfc700Fail } from "@/lib/avionics/gfc700";
import { kap140Key, kap140Fail, kap140Phase } from "@/lib/avionics/kap140";
import { NAV3_BUSES } from "@/aircraft/cessna/electrical";
import { BUSES as sr20, CANOPY_T } from "@/aircraft/sr20/model";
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

const glass = { sr20: sr20Data, sr22t: sr22tData, c172s: c172sData, c182t: c182tData, da40: da40Data };

function displayInputs(data, pfd, mfd) {
  const { f } = data;
  return {
    pfd,
    mfd,
    powered: pfd || mfd,
    gdu: displayJSON(data),
    pitch: f.fail?.att ? null : f.pitch,
    bank: f.fail?.att ? null : f.roll,
    heading: f.fail?.hdg ? null : f.hdg,
    airspeed: f.fail?.air ? null : f.ias,
    altitude: f.fail?.air ? null : f.alt,
    verticalSpeed: f.fail?.air ? null : f.vs,
  };
}

export function pitotDisplay(s, inputs) {
  // Read the switch directly on a paused frame. The pressure solver keeps
  // sampling the ADC even while the six-pack panel is selected.
  const pfd = { ...s.pfd, valid: !inputs.failures.adc };
  const data = pfdData({ pfd, baro: inputs.cockpit.baro, oat: s.oat, pitch: pitchOf(s) });
  return { ...displayInputs(data, true, false), singleDisplay: true };
}

/** The PFD and MFD pages for the current state, whichever system is on screen. */
export function glassInputs(id, s, E, live, time) {
  if (!glass[id]) return;
  // In reversion both powered screens use the same composite PFD + EIS.
  // Power remains independent, including while the simulation is paused.
  const reversion = (E.pfd || E.mfd) && (s.avx.backup || !E.pfd || !E.mfd);
  const { fs, afcs, kap } = live;
  // A switch can change during pause, before the next fixed flight step.
  // The SR20 flies without an autopilot and reports its own ADAHRS failures.
  const guided = afcs || kap;
  const sample = guided
    ? {
        ...live,
        fs: {
          ...fs,
          fail: { att: !E.ahrs, hdg: !E.ahrs, air: !E.adc },
          navValid: navReceiverValid(fs.navSrc, E.gia1, E.gia2),
        },
      }
    : live;
  const data = glass[id](s, E, reversion, sample);
  data.t ??= time;
  return displayInputs(data, E.pfd, E.mfd);
}

export function instruments(id, system, s, E, live, ui, time) {
  if (!["avionics", "autopilot"].includes(system) || !glass[id]) return;
  const { fs, afcs, kap } = live;
  const guided = afcs || kap;
  ui.flight = glassInputs(id, s, E, live, time);
  if (system === "avionics") ui.flight.distribution = distribution(id, s, E);
  if (!guided) {
    if (live.capsT >= (fs ? CANOPY_T : 0)) ui.flight.airspeed = null;
    return;
  }
  if (system !== "autopilot") return selections(id, live, ui);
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
  selections(id, live, ui);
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

// HDG, CRS, ALT and the CDI source are common to both study views.
function selections(id, live, ui) {
  const { fs } = live;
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
  // Match the web CDI cycle. NAV2 is always a VOR and only the Cessna
  // studies let the user change the NAV1 tuning from LOC to VOR.
  ui.control(
    "fs:navSrc",
    "CDI source",
    fs.navSrc,
    (navSrc) => {
      live.fs = { ...live.fs, navSrc };
    },
    id === "da40" ? ["GPS", "LOC1", "VOR2"] : ["GPS", "VOR1", "LOC1", "VOR2"],
    "Flight instruments",
  );
  ui.action(
    "fs:sync",
    "Sync heading",
    () => {
      live.fs = { ...live.fs, hdgBug: Math.round(live.fs.hdg) % 360, hdgTurn: undefined };
    },
    "Flight instruments",
  );
}
