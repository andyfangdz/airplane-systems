/**
 * Source-backed SR20 connectivity. POH 11934-005 7-50/7-74 schematics and 7-49–7-91;
 * AMM 12137-002 ATA24/31/34; Garmin 190-02183-01 Rev A pp. 1–2 identifies data protocols.
 * Power: gold. Digital avionics data: cyan. RF/audio: purple. Cooling: blue.
 * Every route is schematic: these lines teach connectivity, not maintenance wire routing.
 */
import type { FlowSpec } from "@/lib/catalogue";
import type { Vec3 } from "@/lib/math";
import { cabinHarness } from "@/lib/cabinRouting";
import { extLit, type Elec, type Sim } from "./model";
import {
  BREAKERS,
  BUS_DEFINITIONS,
  DISPLAY_FEEDS,
  breakerPowered,
  connectionPowered,
  type BreakerId,
  AVIONICS_DATA_LINKS,
  dataLinkAvailable,
  dataLinkFitted,
  loadPowered,
  type AvionicsDataLinkId,
  type LoadId,
} from "./electrical-installation";
import { ALTERNATOR } from "./engine-anchors";
import { panelRise, underSpar } from "./wiring";
import { MASTER_SWITCH } from "./parts/cabin";
import { AVIONICS_RELAYS, BREAKER_FEED as CB, CONVENIENCE_CONTROLLER, WING_HARNESS } from "./parts/electrical-harness";
import { MCU, MCU_RELAY, CONV_FUSE, BAT_1, BAT2_BOX, BAT2_RELAY, GROUND_POWER } from "./parts/electrical";
import {
  ADAHRS_1,
  ADAHRS_2,
  GIA_1,
  GIA_2,
  GEA_71,
  PFD_CONN,
  MFD_CONN,
  MD302_POS,
  GMA_350,
  GCU_479,
  GMC_707,
  XPDR,
  MAG_WIRES,
  PFD_FAN,
  MFD_FAN,
  IAU_FAN,
  SPEAKER,
  MICROPHONE,
  ANTENNA_PORT,
  MARKER_ANTENNA,
  GDL_69A,
  GSR_56,
  GATEWAY,
  WX_500,
  GTS_800,
  KN_63,
} from "./parts/avionics";
import { FUSE, fLE, fus, hingeX } from "./geometry";

const F: FlowSpec[] = [];
const add = (
  key: string,
  pts: FlowSpec["pts"],
  name: string,
  note: string,
  sys: FlowSpec["sys"] = ["avionics"],
  extra: Partial<FlowSpec> = {},
) => {
  F.push({
    key,
    pts,
    name,
    note: note + " Routing schematic.",
    sys,
    color: "#2B6F86",
    pcolor: "#5CDBE8",
    r: 0.004,
    size: 0.023,
    count: 8,
    tension: 0.1,
    ...extra,
  });
};
const power = (key: string, pts: FlowSpec["pts"], name: string, note: string) =>
  add(key, pts, name, note, ["electrical", "avionics"], { color: "#B78E37", pcolor: "#FFD34D", r: 0.005 });
const panelData = (key: string, a: Vec3, b: Vec3, name: string, note: string, laneY: number) => {
  // Cross below the racks. Keep display links in the gap behind the panel,
  // and equipment-to-equipment links clear of both long GIA enclosures.
  const display = b === PFD_CONN || b === MFD_CONN;
  const x = display ? 2.33 : 2.51;

  const exit: Vec3 = [a[0] < 2.3 ? 2.36 : a[0], laneY, a[2]];
  add(key, [a, exit, [x, laneY, b[2]], b], name, note, ["avionics"], { tension: 0 });
};

/* Source output, field control, batteries and MCU distribution. */
power(
  "alt1",
  [ALTERNATOR[1], [3.3, -0.47, 0.28], [2.9, -0.43, -0.1], MCU],
  "ALT 1 output",
  "100 A alternator output through the 100 A MCU fuse to MDB 1 (POH 7-49/7-51)",
);
power(
  "alt2",
  [ALTERNATOR[2], [3.3, -0.47, -0.28], [2.9, -0.3, -0.34], MCU],
  "ALT 2 output",
  "70 A alternator to MDB 2. The model follows the 80 A fuse in POH 7-51 text. Fig 7-10 and AMM 24-30 p. 1 show 60 A",
);
const batteryTrunk: Vec3[] = [BAT_1, [2.625, -0.18, 0.27], [2.625, -0.19, -0.27]];
power(
  "bat1",
  [...batteryTrunk, MCU_RELAY.bat1],
  "BAT 1 feed",
  "BAT 1 contactor to MCU main/essential distribution and starter contactor (POH 7-50/7-55)",
);
power(
  "cb",
  [
    MCU,
    [2.565, -0.38, -0.306],
    [2.565, -0.57, -0.306],
    [2.13, -0.58, -0.29],
    [1.79, -0.55, -0.106],
    [1.79, -0.424, -0.106],
    CB,
  ],
  "MCU ↔ breaker panel",
  "Eight 30 A feeders share this drawing. On BAT 2 alone, reverse motion shows only the essential connection from ESS BUS 1 through ESSENTIAL POWER to the MCU (POH Fig 7-10, 7-51–52)",
);
power(
  "bat2",
  [
    BAT2_RELAY,
    [-0.49, -0.31, -0.3],
    [-0.24, -0.48, -0.315],
    [0.13, -0.57, -0.314],
    [0.7, -0.61, -0.22],
    ...underSpar(-0.105),
    [1.77, -0.55, -0.12],
    CB,
  ],
  "BAT 2 feed",
  "BAT 2 relay through 20 A BAT 2 breaker to ESS BUS 1; ESS BUS 2 backfeed through 20 A ESSENTIAL POWER (POH 7-52/7-55)",
);
power(
  "bat2Series",
  [
    [BAT2_BOX[0] - 0.07, BAT2_BOX[1] + 0.035, BAT2_BOX[2]],
    [BAT2_BOX[0], BAT2_BOX[1] + 0.043, BAT2_BOX[2]],
    [BAT2_BOX[0] + 0.07, BAT2_BOX[1] + 0.035, BAT2_BOX[2]],
  ],
  "BAT 2 series jumper",
  "Two 12 V 7 Ah units in series give 24 V 7 Ah (POH 7-49)",
);
power(
  "bat2Contactor",
  [
    [BAT2_BOX[0] + 0.11, BAT2_BOX[1] + 0.035, BAT2_BOX[2]],
    [BAT2_BOX[0] + 0.16, BAT2_BOX[1] + 0.02, BAT2_BOX[2]],
    BAT2_RELAY,
  ],
  "BAT 2 → local relay",
  "BAT 2 master commands the relay beside the container (AMM 24-30 p. 5)",
);
power(
  "groundPower",
  [GROUND_POWER, [2.535, -0.28, -0.581], [2.58, -0.22, -0.39], MCU_RELAY.external],
  "Ground power → MCU",
  "Two power pins and short relay control contact; regulated 28 V, BAT 1 ON and correct polarity required (POH 7-56; AMM 24-40 p. 1). External power not simulated",
);
for (const n of [1, 2] as const) {
  const sw = n === 1 ? MASTER_SWITCH.alt1 : MASTER_SWITCH.alt2;
  const relay = n === 1 ? MCU_RELAY.alt1 : MCU_RELAY.alt2;
  power(
    `altField${n}`,
    [
      CB,
      [1.84, -0.394, -0.059],
      [2.14, -0.33, -0.059],
      [2.23, -0.11, -0.059],
      [2.295, -0.11, -0.15],
      [2.295, -0.022, sw[2]],
      sw,
      [2.32, -0.026, sw[2]],
      [2.425, -0.14, relay[2]],
      [2.555, -0.148, relay[2]],
      relay,
      [2.8, -0.33, -0.31],
      [2.87, -0.47, n === 1 ? 0.09 : -0.27],
      [3.16, -0.48, n === 1 ? 0.1 : -0.27],
      [3.3, -0.455, ALTERNATOR[n][2]],
      ALTERNATOR[n],
    ],
    `ALT ${n} field wiring`,
    `The 5 A ALT ${n} breaker on ${n === 1 ? "A/C BUS 1" : "ESS BUS 2"} supplies the field circuit. The bolster switch controls the relay in the MCU (POH 7-55)`,
  );
}
power(
  "avionicsMaster",
  [
    MASTER_SWITCH.avionics,
    [2.32, -0.026, -0.266],
    [2.32, -0.105, -0.028],
    [2.2, -0.28, -0.028],
    [2, -0.356, -0.062],
    AVIONICS_RELAYS,
  ],
  "AVIONICS master control",
  "Bolster switch to the AVIONICS bus relays (POH 7-56)",
);
power(
  "avionicsFeed",
  [CB, [1.7, -0.4, -0.105], AVIONICS_RELAYS],
  "MAIN BUS 1 → AVIONICS",
  "10 A AVIONICS breaker through the master relays (POH 7-53, 7-56)",
);
power(
  "convBus",
  [
    ...batteryTrunk,
    CONV_FUSE,
    [2.55, -0.145, -0.32],
    [2.39, -0.13, -0.036],
    [2.237, -0.14, -0.036],
    [2.15, -0.4, -0.036],
    [1.85, -0.41, -0.06],
    CB,
  ],
  "BAT 1 → CONV bus",
  "Direct supply through the 5 A fuse on top of the MCU, independent of the BAT 1 master (POH 7-52)",
);
add(
  "convController",
  [
    CB,
    [1.73, -0.57, 0.12],
    ...underSpar(0.105).reverse(),
    [0.75, -0.62, 0.27],
    [0.54, -0.62, 0.36],
    CONVENIENCE_CONTROLLER,
  ],
  "CONV LIGHTS → convenience controller",
  "The 5 A breaker supplies the controller under the RH rear seat even with the masters off (POH 7-61, Fig 7-20 item 15 and AMM 24-50)",
  ["electrical", "lighting"],
  { color: "#B78E37", pcolor: "#FFD34D" },
);
for (const side of ["L", "R"] as const)
  add(
    `wingLights${side}`,
    WING_HARNESS[side],
    `${side}H wingtip lighting bundle`,
    "Shows an active feed when NAV or STROBE has power. The two circuits have independent switches and breakers (POH 7-51, Figs 7-10 and 7-11)",
    ["electrical", "lighting"],
    { tube: false, pcolor: "#FFD34D", count: 14 },
  );
add(
  "mcuShuntData",
  [MCU, [2.57, -0.28, -0.26], [2.57, -0.26, 0.3], GEA_71],
  "MCU → GEA electrical measurements",
  "Three MCU current shunts; electrical data acquired by GEA for engine indicating (AMM 24-30 p. 5; POH 7-56)",
  ["electrical", "avionics"],
);

/* Separate redundant supply circuits, rather than one common avionics-master feed. */
const displayAnchors = { pfd: PFD_CONN, mfd: MFD_CONN, standby: MD302_POS };
for (const [key, feed] of Object.entries(DISPLAY_FEEDS)) {
  const end = displayAnchors[feed.load],
    breaker = BREAKERS[feed.breaker],
    offset = key.endsWith("A") ? -0.016 : 0.016,
    label = breaker.label,
    bus = BUS_DEFINITIONS[breaker.bus].label;
  power(
    key,
    [
      CB,
      [1.9, -0.44, offset],
      [2.13, -0.44, offset],
      [2.24, -0.124, offset],
      [2.35, -0.124, end[2] + offset],
      [2.35, end[1], end[2] + offset],
      end,
    ],
    `${label} display feed`,
    `Independent ${breaker.rating.value} A ${label} supply on ${bus}; either display feed powers unit (POH 7-15–7-16/7-75)`,
  );
  F.at(-1)!.connection = key;
}

/* POH Fig 7-17: no direct GIA 1↔GIA 2 link. Displays bridge their independent HSDB channels. */
panelData(
  "gia1Pfd",
  GIA_1,
  PFD_CONN,
  "GIA 1 ↔ PFD",
  "Paired HSDB Ethernet link (Garmin 190-02183-01 p. 1; AMM 31-40 p. 1)",
  0.024,
);
panelData(
  "gia2Mfd",
  GIA_2,
  MFD_CONN,
  "GIA 2 ↔ MFD",
  "Paired HSDB Ethernet link (Garmin 190-02183-01 p. 1; AMM 31-40 p. 1)",
  0.03,
);
panelData(
  "pfdMfd",
  PFD_CONN,
  MFD_CONN,
  "PFD ↔ MFD data bus",
  "Display-to-display HSDB Ethernet (POH 7-75; Garmin 190-02183-01 p. 1)",
  0.09,
);
panelData(
  "adahrsPfd",
  ADAHRS_1,
  PFD_CONN,
  "ADAHRS 1 → PFD",
  "ARINC429 attitude/air data; primary direct display link in POH Fig 7-17,7-74",
  0.018,
);
panelData(
  "adahrs2Mfd",
  ADAHRS_2,
  MFD_CONN,
  "ADAHRS 2 → MFD (optional)",
  "Optional ARINC429 attitude/air data; second direct display link in POH Fig 7-17,7-74",
  0.016,
);
for (const [n, ad] of [
  [1, ADAHRS_1],
  [2, ADAHRS_2],
] as const) {
  add(
    n === 1 ? "magData" : "magData2",
    MAG_WIRES[n],
    `MAG ${n} → ADAHRS ${n}`,
    "RS-485 magnetic field data on its physical harness (Garmin 190-02183-01 p. 1; SR20 AMM 34-20 p. 2)",
    ["avionics"],
    { tube: false, tension: 0.1 },
  );
  for (const [g, gia] of [
    [1, GIA_1],
    [2, GIA_2],
  ] as const)
    panelData(
      `adahrs${n}Gia${g}`,
      ad,
      gia,
      `ADAHRS ${n} ↔ GIA ${g}`,
      "Air/attitude data and GIA GPS aiding per POH 7-76 and Fig 7-17,7-74; GSU ARINC429 interface (Garmin p. 1)",
      0.01 + n * 0.006 + g * 0.003,
    );
}
for (const [n, gia] of [
  [1, GIA_1],
  [2, GIA_2],
] as const) {
  panelData(
    `geaData${n}`,
    GEA_71,
    gia,
    `GEA → GIA ${n}`,
    "RS-485 engine/airframe measurements to both GIAs (Garmin 190-02183-01 p. 1; POH Fig 7-17,7-74)",
    0.025 + n * 0.005,
  );
  panelData(
    `audioGia${n}`,
    GMA_350,
    gia,
    `GMA ↔ GIA ${n}`,
    "RS-232 audio-panel control plus radio audio interfaces (Garmin 190-02183-01 p. 1; POH 7-80)",
    -0.01 + n * 0.012,
  );
}
for (const [name, unit, base] of [
  ["FMS keyboard", GCU_479, "gcu"],
  ["autopilot controller", GMC_707, "gmc"],
] as const)
  for (const [tag, display] of [
    ["Pfd", PFD_CONN],
    ["Mfd", MFD_CONN],
  ] as const)
    panelData(
      base + tag,
      unit,
      display,
      `${name} ↔ ${tag === "Pfd" ? "PFD" : "MFD"}`,
      "RS-232 control interface to displays (Garmin 190-02183-01 p. 1; POH Fig 7-17,7-74)",
      0.012 + (tag === "Pfd" ? 0 : 0.012),
    );
// Elevation follows the narrowing aft fuselage. Span the carry-through in the
// same underfloor passage as the tail bundle, clear of the optional A/C unit.
const cabinLane = (x: number, side: number): Vec3 => {
  const z = side * Math.min(x >= 0 && x < 1 ? 0.401 : 0.32, fus(x).hw * 0.66);
  return [x, FUSE.lowerSkinY(x, z) + Math.max(0.042, fus(x).hh * 0.1), z];
};
function floorRun(start: number, finish: number, side: number) {
  const stations: Vec3[] = [
    ...[-3.1, -2.8, -2.4, -2.05, -1.6, -1.15, -0.85, -0.55, -0.25, 0.05, 0.65].map((x) => cabinLane(x, side)),
    ...underSpar(side * 0.135),
    ...[1.71, 2.01, 2.31].map((x) => cabinLane(x, side)),
  ];
  const between = stations.filter(([x]) => x > Math.min(start, finish) && x < Math.max(start, finish));
  return start > finish ? between.reverse() : between;
}
function aftData(unit: Vec3, panel: Vec3): Vec3[] {
  const side = Math.sign(unit[2]);
  return [
    unit,
    cabinLane(unit[0], side),
    ...floorRun(unit[0], 2.26, side),
    ...panelRise(side * 0.31),
    [2.37, -0.138, panel[2]],
    [2.37, 0.012, panel[2]],
    panel,
  ];
}
add(
  "xpdrData",
  aftData(XPDR, GIA_1),
  "Transponder ↔ GIA 1",
  "RS-232 transponder control/data to primary GIA (POH 7-79; AMM 34-50 troubleshooting)",
  ["avionics"],
  { tension: 0 },
);

/* Optional systems keep their model identity and documented integration paths. */
add(
  "xmData",
  aftData(GDL_69A, MFD_CONN),
  "XM receiver ↔ MFD (optional)",
  "Satellite weather and control to MFD; display bus carries it to PFD (POH 7-84–7-85; Garmin p. 2)",
  ["avionics"],
  { tension: 0 },
);
add(
  "iridiumData",
  aftData(GSR_56, GIA_1),
  "Iridium ↔ primary GIA (optional)",
  "RS-232 satellite voice/data transceiver integration (POH 7-84; Garmin p. 2)",
  ["avionics"],
  { tension: 0 },
);
add(
  "gatewayData",
  aftData(GATEWAY, GIA_1).reverse(),
  "Avionics → gateway (optional)",
  "Read-only ARINC429 on same line feeding RDM300; gateway cellular upload on ground (AMM 31-70 p. 1)",
  ["avionics"],
  { tension: 0 },
);
add(
  "wxData",
  aftData(WX_500, GIA_2),
  "WX-500 → GIA 2 (optional)",
  "Lightning discharge range/bearing data every 2 seconds via secondary GIA (POH 7-85)",
);
add(
  "trafficData",
  [
    GTS_800,
    [1.7, -0.57, -0.32],
    ...panelRise(-0.29),
    [2.35, -0.166, -0.29],
    [2.35, 0.1, -0.24],
    ADAHRS_1,
    [2.5, 0.026, -0.24],
    [2.5, 0.026, 0.2],
    GIA_2,
  ],
  "Traffic ↔ secondary GIA / ADC (optional)",
  "GTS800 uses secondary GIA inputs via primary ADC, as POH 7-85 describes; schematic path includes primary ADAHRS",
);
add(
  "dmeData",
  [KN_63, ...panelRise(-0.33), [2.4, -0.166, -0.21], [2.4, -0.166, 0.2], GIA_2],
  "KN63 DME ↔ GIA 2 (optional)",
  "Pulse-pair distance data through secondary GIA (POH 7-86)",
);

/* RF/audio connectivity; sidewall and underfloor lanes preserve the instrument faces.
 * The POH defines antenna/LRU locations and links, not harness routing. These lanes are schematic.
 * Sharp polygonal turns use zero curve tension so interpolation cannot bow through the displays.
 */
export const RF_AUDIO_KEYS = [
  "com1Coax",
  "com2Coax",
  "gps1Coax",
  "gps2Coax",
  "navCoax1",
  "navCoax2",
  "xpdrCoax",
  "speakerAudio",
  "microphoneAudio",
  "iridiumAudio",
  "xmAudio",
  "markerCoax",
  "xmCoax",
  "iridiumCoax",
  "wxCoax",
  "trafficTopCoax",
  "trafficBottomCoax",
  "dmeCoax",
] as const;
/** From the source connector to a sidewall/floor lane. Audio exits into the console body (+x). */
const rfEnd = (p: Vec3, side: number): Vec3[] => {
  if (p === GMA_350) return [p, [2.39, p[1], p[2]], [2.39, -0.165, side * 0.413], ...panelRise(side * 0.428).reverse()];
  if (p[0] > 2.3) return [p, [2.57, p[1], p[2]], [2.57, -0.018, side * 0.428], ...panelRise(side * 0.428).reverse()];
  const lane = cabinLane(p[0], side),
    middle = fus(p[0]).cy;
  if (p === MICROPHONE) return [p, [1.39, -0.3, -0.1], [1.55, -0.35, -0.1], [1.61, -0.61, -0.1]];
  if (p === GSR_56) return [p, [p[0], -0.22, p[2]], lane];
  if (p === ANTENNA_PORT.com2) return [p, [p[0], p[1] + 0.02, 0], lane];
  if (p === GTS_800) return [p, [1.63, -0.616, -0.155]];
  if (p === MARKER_ANTENNA) return [p, [0.11, -0.573, 0], cabinLane(0.16, side)];
  if (p[1] <= lane[1] + 0.08) return [p, [p[0], lane[1], p[2]], lane];
  if (p[1] > 0.3) {
    // Bring overhead cables down the forward post once. Ending back below
    // the roof terminal would double back through the spar and seat rails.
    const post = 2.02;
    const floor = p[0] >= 0.76 ? cabinLane(post, side) : lane;
    // The GPS 2 and Iridium leads descend beside the stowed parachute straps.
    const inset = p === ANTENNA_PORT.gps2 ? 0.064 : 0.04;
    return cabinHarness(FUSE, p, floor, 2.48, side, inset, { x: post, from: 0.76, to: post });
  }
  // Move across the widest section before descending: a diagonal from a side LRU toward a belly port cuts the skin.
  return [p, [p[0], middle, p[2]], [p[0], middle, lane[2]], lane];
};
/** NAV coax descends inside the fixed fin, then enters the tailcone on its centerline. */
const navLead = (p: Vec3, side: number): Vec3[] => {
  const levels = [p[1] - 0.04, 0.9, 0.65, 0.4, 0.2, 0.1].filter((y) => y < p[1]);
  const finPoints = levels.map((y): Vec3 => [(fLE(y) + hingeX(y)) / 2, y, 0]);
  const root = finPoints.at(-1)!;
  return [p, ...finPoints, [root[0], fus(root[0]).cy, 0], cabinLane(root[0], side)];
};
const rf = (key: (typeof RF_AUDIO_KEYS)[number], a: Vec3, b: Vec3, name: string, note: string) => {
  const side = /^(?:com2|gps2|navCoax2|xpdr|xm)/.test(key) ? 1 : -1;
  const from = key.startsWith("navCoax") ? navLead(a, side) : rfEnd(a, side),
    to = rfEnd(b, side);
  const start = from.at(-1)![0],
    finish = to.at(-1)![0];
  add(
    key,
    [...from, ...floorRun(start, finish, side), ...to.reverse()],
    name,
    note + " Sidewall/underfloor lane and connector offsets approximate.",
    ["avionics"],
    {
      color: "#725581",
      pcolor: "#D69DDB",
      r: 0.004,
      count: 5,
      tension: 0,
    },
  );
};
rf(
  "com1Coax",
  GIA_1,
  ANTENNA_PORT.com1,
  "COM1 antenna coax",
  "Top passenger-compartment rod to GIA 1 VHF transmitter/receiver (POH 7-90)",
);
rf(
  "com2Coax",
  GIA_2,
  ANTENNA_PORT.com2,
  "COM2 antenna coax",
  "Belly baggage-compartment rod to GIA 2 VHF transmitter/receiver (POH 7-90)",
);
rf(
  "gps1Coax",
  ANTENNA_PORT.gps1,
  GIA_1,
  "GPS1 antenna coax",
  "Top passenger-compartment GPS1/XM combination antenna to primary GPS receiver (POH 7-90)",
);
rf(
  "gps2Coax",
  ANTENNA_PORT.gps2,
  GIA_2,
  "GPS2 antenna coax",
  "Combination GPS2/Iridium antenna forward of baggage window to secondary GPS receiver (POH 7-90)",
);
for (const [n, gia] of [
  [1, GIA_1],
  [2, GIA_2],
] as const)
  rf(
    `navCoax${n}`,
    ANTENNA_PORT.nav,
    gia,
    `NAV antenna → GIA ${n}`,
    "Fin-top antenna feeds both VOR/localizer and glideslope receivers; passive split depicted schematically (POH 7-90)",
  );
rf(
  "xpdrCoax",
  XPDR,
  ANTENNA_PORT.xpdr,
  "Transponder antenna coax",
  "Transponder to belly antenna aft of baggage bulkhead, RH side (POH 7-90)",
);
rf(
  "speakerAudio",
  GMA_350,
  SPEAKER,
  "Audio panel → cabin speaker",
  "Cabin speaker ahead of the rear seats, POH Fig 7-20 item 13, 7-89; audio panel feed",
);
rf(
  "microphoneAudio",
  MICROPHONE,
  GMA_350,
  "Cabin microphone → audio panel (optional)",
  "Optional microphone beside console, POH Fig 7-20 item 27, 7-89",
);
rf(
  "iridiumAudio",
  GSR_56,
  GMA_350,
  "Iridium telephone audio (optional)",
  "Analog TEL audio input from GSR56 (POH 7-84; Garmin p. 2)",
);
rf(
  "xmAudio",
  GDL_69A,
  GMA_350,
  "XM entertainment audio (optional)",
  "XM digital entertainment receiver to cabin audio panel (POH 7-84)",
);
rf(
  "markerCoax",
  MARKER_ANTENNA,
  GMA_350,
  "Marker beacon antenna coax",
  "Sled beneath baggage floor inside airplane with A/C installation, to GMA marker receiver (POH 7-90)",
);

for (const [key, port, receiver, label] of [
  ["xmCoax", ANTENNA_PORT.gps1, GDL_69A, "GPS 1/XM → GDL 69A"],
  ["iridiumCoax", ANTENNA_PORT.gps2, GSR_56, "GPS 2/Iridium → GSR 56"],
  ["wxCoax", ANTENNA_PORT.stormscope, WX_500, "Stormscope antenna → WX-500"],
  ["trafficTopCoax", ANTENNA_PORT.trafficTop, GTS_800, "Upper traffic antenna → GTS 800"],
  ["trafficBottomCoax", ANTENNA_PORT.trafficBottom, GTS_800, "Lower traffic antenna → GTS 800"],
  ["dmeCoax", ANTENNA_PORT.dme, KN_63, "DME antenna → KN 63"],
] as const)
  rf(
    key,
    port,
    receiver,
    label + " (optional)",
    "Antenna and receiver locations from POH 7-84–86, Fig 7-20 and 7-90. Line represents the antenna connection",
  );

// Only the short skin transition at the antenna is external. The NAV leads run inside the fin.
export const EXTERIOR_RF_PORTS: Record<string, { end: "start" | "finish"; length: number }[]> = {};
for (const key of RF_AUDIO_KEYS) {
  const { pts } = F.find((f) => f.key === key)!;
  for (const port of Object.values(ANTENNA_PORT)) {
    if (port === ANTENNA_PORT.nav) continue;
    if (pts[0] === port || pts.at(-1) === port)
      EXTERIOR_RF_PORTS[key] = [{ end: pts[0] === port ? "start" : "finish", length: 0.025 }];
  }
}

/* Ambient-air cooling ducts: actual powered fan branch determines particle movement. */
for (const [key, fan, dest, note] of [
  ["pfdCooling", PFD_FAN, PFD_CONN, "PFD heat-sink airflow from 5 A AVIONICS FAN 2 on MAIN BUS 2"],
  ["mfdCooling", MFD_FAN, MFD_CONN, "MFD heat-sink airflow from 5 A AVIONICS FAN 1 on NON ESS BUS"],
  ["iauCooling1", IAU_FAN, GIA_1, "IAU fan duct to primary GIA from 5 A AVIONICS FAN 2 on MAIN BUS 2"],
  ["iauCooling2", IAU_FAN, GIA_2, "IAU fan duct to secondary GIA from 5 A AVIONICS FAN 2 on MAIN BUS 2"],
] as const)
  add(
    key,
    fan === IAU_FAN
      ? [fan, [2.405, -0.02, fan[2]], [2.405, 0.018, dest[2]], dest]
      : [fan, [2.35, fan[1], dest[2]], [2.35, dest[1], dest[2]], dest],
    key.startsWith("iau") ? "Integrated-avionics cooling duct" : "Display heat-sink airflow",
    note + " (POH 7-91; AMM 21-20 p. 1)",
    ["avionics"],
    { color: "#536A74", pcolor: "#9BDDEB", r: 0.008, size: 0.027 },
  );

for (const flow of F) if (flow.key in AVIONICS_DATA_LINKS) flow.connection = flow.key;
export const ELECTRICAL_AVIONICS_DEPTH_FLOWS = F;
export const OPTIONAL_ADAHRS2_FLOW_KEYS = new Set(
  Object.keys(AVIONICS_DATA_LINKS).filter((id) => !dataLinkFitted(id as AvionicsDataLinkId, { dualAdahrs: false })),
);
export const electricalAvionicsFlowFitted = (f: FlowSpec, s: Sim) =>
  s.avx.dualAdahrs || !OPTIONAL_ADAHRS2_FLOW_KEYS.has(f.key);

/** Explanatory motion is gated by the relevant breaker and by both powered endpoints. */
export function electricalAvionicsDepthRates(s: Sim, E: Elec): Record<string, number> {
  const pw = (breaker: BreakerId) => breakerPowered(breaker, E, s.cb);
  const available = (load: LoadId) => {
    if (load === "pfd") return E.pfd;
    if (load === "mfd") return E.mfd;
    if (load === "adahrs1") return E.ahrs1;
    if (load === "adahrs2") return E.ahrs2;
    if (load === "eis") return E.eisPwr;
    return loadPowered(load, E, s.cb, s.avx);
  };
  const gia1 = pw("gia1"),
    gia2 = pw("gia2");
  const audio = pw("audio"),
    xpdr = pw("transponder");
  const keypads = pw("keypads"),
    weather = pw("weather");
  const lit = extLit(s, E);
  const wingLights = Number(lit.nav || lit.strobe);
  const bat2Current = E.bat2ok ? (E.bat2Charging ? -0.6 : Number(E.bat2Supplying)) : 0;
  const R: Record<string, number> = {
    avionicsMaster: Number(E.avx > 0),
    avionicsFeed: Number(E.avx > 0),
    convBus: Number(E.conv > 0),
    convController: Number(E.convPwr),
    wingLightsL: wingLights,
    wingLightsR: wingLights,
    xmCoax: Number(weather),
    iridiumCoax: Number(weather),
    wxCoax: Number(weather),
    trafficTopCoax: Number(pw("traffic")),
    trafficBottomCoax: Number(pw("traffic")),
    dmeCoax: Number(pw("dme")),
    alt1: Number(E.alt1),
    alt2: Number(E.alt2),
    bat1: E.bat1ok ? (E.bat1Charging ? -0.6 : 1) : 0,
    cb: E.mdb1 > 0 || E.mdb2 > 0 ? 1 : E.edb > 0 ? -1 : 0,
    bat2: bat2Current,
    bat2Series: bat2Current,
    bat2Contactor: bat2Current,
    groundPower: 0,
    altField1: Number(s.elec.alt1 && pw("alt1")),
    altField2: Number(s.elec.alt2 && pw("alt2")),
    mcuShuntData: Number(E.eisPwr && (E.mdb1 > 0 || E.mdb2 > 0)),
    pfdFeedA: Number(connectionPowered("pfdFeedA", E, s.cb)),
    pfdFeedB: Number(connectionPowered("pfdFeedB", E, s.cb)),
    mfdFeedA: Number(connectionPowered("mfdFeedA", E, s.cb)),
    mfdFeedB: Number(connectionPowered("mfdFeedB", E, s.cb)),
    standbyFeedA: Number(connectionPowered("standbyFeedA", E, s.cb)),
    standbyFeedB: Number(connectionPowered("standbyFeedB", E, s.cb)),
    gia1Pfd: Number(dataLinkAvailable("gia1Pfd", available)),
    gia2Mfd: Number(dataLinkAvailable("gia2Mfd", available)),
    pfdMfd: Number(dataLinkAvailable("pfdMfd", available)),
    adahrsPfd: Number(dataLinkAvailable("adahrsPfd", available)),
    adahrs2Mfd: Number(dataLinkAvailable("adahrs2Mfd", available)),
    magData: Number(dataLinkAvailable("magData", available)),
    magData2: Number(dataLinkAvailable("magData2", available)),
    adahrs1Gia1: Number(dataLinkAvailable("adahrs1Gia1", available)),
    adahrs1Gia2: Number(dataLinkAvailable("adahrs1Gia2", available)),
    adahrs2Gia1: Number(dataLinkAvailable("adahrs2Gia1", available)),
    adahrs2Gia2: Number(dataLinkAvailable("adahrs2Gia2", available)),
    geaData1: Number(dataLinkAvailable("geaData1", available)),
    geaData2: Number(dataLinkAvailable("geaData2", available)),
    audioGia1: Number(audio && gia1),
    audioGia2: Number(audio && gia2),
    gcuPfd: Number(keypads && E.pfd),
    gcuMfd: Number(keypads && E.mfd),
    gmcPfd: Number(keypads && E.pfd),
    gmcMfd: Number(keypads && E.mfd),
    xpdrData: Number(xpdr && gia1),
    xmData: Number(weather && E.mfd),
    iridiumData: Number(weather && gia1),
    gatewayData: Number(E.convPwr && gia1),
    wxData: Number(weather && gia2),
    trafficData: Number(pw("traffic") && E.ahrs1 && gia2),
    dmeData: Number(pw("dme") && gia2),
    com1Coax: Number(pw("com1")),
    com2Coax: Number(pw("com2")),
    gps1Coax: Number(gia1),
    gps2Coax: Number(gia2),
    navCoax1: Number(gia1),
    navCoax2: Number(gia2),
    xpdrCoax: Number(xpdr),
    speakerAudio: Number(audio),
    microphoneAudio: Number(audio),
    iridiumAudio: Number(weather && audio),
    xmAudio: Number(weather && audio),
    markerCoax: Number(audio),
    pfdCooling: Number(E.fan2),
    mfdCooling: Number(E.fan1),
    iauCooling1: Number(E.fan2),
    iauCooling2: Number(E.fan2),
  };
  return R;
}
