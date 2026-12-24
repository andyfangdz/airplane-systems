/**
 * SR20 protection and schematic harness bundles; imports only earlier registered sections.
 * AMM 12137-002 24-50 pp. 2–3 defines relay/TVS hardware. Harness routes are illustrative,
 * not maintenance routing, wire gauges or installation dimensions.
 */
import type { EngineGroup } from "../engine-groups";
import { glowAnim } from "@/lib/anims";
import { toVec3, type Vec3 } from "@/lib/math";
import { box, cyl, tubeGeo, wingP } from "../geometry";
import { useSR20 } from "../store";
import { part } from "./catalogue";
import { ENGINE_HARNESS } from "../engine-anchors";
import { underSpar } from "../wiring";
import { BREAKER_PANEL, MASTER_SWITCH } from "./cabin";
import { BAT2_RELAY, MCU_RELAY } from "./electrical";
import { LIGHTS } from "./lights";
import { ADAHRS_1, ADAHRS_2, GEA_71, GIA_1, MD302_POS, PFD_CONN, dualAdahrsFitted } from "./avionics";

const S = () => useSR20.getState();
export const BREAKER_FEED: Vec3 = [BREAKER_PANEL[0], BREAKER_PANEL[1], BREAKER_PANEL[2] + 0.01];
export const AVIONICS_RELAYS: Vec3 = [1.64, -0.37, -0.11];
part(() => box(0.04, 0.03, 0.035), ["electrical"], {
  id: "parts.electrical-harness.avionics-master-relays.001",
  pos: AVIONICS_RELAYS,
  name: "Avionics master relays",
  note: "AVIONICS master energizes relays connecting the 10 A AVIONICS breaker on MAIN BUS 1 to the AVIONICS bus (POH 7-53, 7-56; AMM 24-50 p. 2). No documented installation coordinates: schematic location behind the breaker panel, approximate.",
  pin: true,
  anim: glowAnim("#7A8288", () => S().s.elec.avionics && S().E.main1 > 0 && !S().s.cb.AVIONICS, ["electrical"]),
});
const TVS_ROWS: [string, string, Vec3, boolean][] = [
  ["adahrs1", "ADAHRS 1 connector", [ADAHRS_1[0] + 0.04, ADAHRS_1[1] - 0.03, ADAHRS_1[2] - 0.045], false],
  ["adahrs2", "ADAHRS 2 connector", [ADAHRS_2[0] + 0.04, ADAHRS_2[1] - 0.03, ADAHRS_2[2] - 0.045], true],
  ["gia1", "GIA 1 connector", [GIA_1[0] + 0.12, GIA_1[1] - 0.06, GIA_1[2]], false],
  ["standby", "standby attitude connector", [MD302_POS[0] + 0.05, MD302_POS[1] - 0.035, MD302_POS[2]], false],
  ["pfdA", "PFD connector", [PFD_CONN[0] + 0.025, PFD_CONN[1] + 0.075, PFD_CONN[2] - 0.045], false],
  ["pfdB", "PFD connector", [PFD_CONN[0] + 0.025, PFD_CONN[1] + 0.075, PFD_CONN[2] + 0.045], false],
  ["breakerA", "circuit-breaker panel", [1.72, -0.36, -0.115], false],
  ["breakerB", "circuit-breaker panel", [1.77, -0.36, -0.115], false],
];
export const HARNESS_TVS: [string, Vec3, boolean][] = TVS_ROWS.map(([, where, pos, optional]) => [
  where,
  pos,
  optional,
]);
for (const [key, where, pos, optional] of TVS_ROWS)
  part(() => cyl(0.006, 0.022, "z"), ["electrical"], {
    id: "parts.electrical-harness.harness-tvs.002",
    instance: key,
    pos,
    color: "#2F3A44",
    name: "Harness TVS",
    note: `Transient-voltage suppressor integral to the harness at the ${where} (AMM 24-50 p. 3). Eight locations for dual-ADAHRS equipment: ADAHRS1/2, GIA1, standby attitude, two PFD and two breaker-panel connectors. Lightning-induced energy dissipates through a semiconductor path to ground (POH 7-52). Placement schematic.`,
    fitted: optional ? dualAdahrsFitted : undefined,
  });
for (const [key, dx] of [
  ["aft", -0.05],
  ["forward", 0.05],
] as const)
  part(() => cyl(0.012, 0.03, "z"), ["electrical"], {
    id: "parts.electrical-harness.console-transient-voltage-suppressor.003",
    instance: key,

    pos: [1.65 + dx, -0.42, 0.1],
    color: "#2F3A44",
    name: "Console transient voltage suppressor",
    note: "One of two TVS on the RH side of the center console (AMM 24-50 p. 3). Protects power entry points from induced lightning transients; position approximate.",
  });
export const CONVENIENCE_CONTROLLER: Vec3 = [0.34, -0.583, 0.24];
part(() => box(0.14, 0.035, 0.1), ["electrical", "lighting"], {
  id: "parts.electrical-harness.convenience-system-controller.004",
  pos: CONVENIENCE_CONTROLLER,
  color: "#4B5860",
  name: "Convenience system controller",
  pin: true,
  note: "Under RH rear seat (POH Fig 7-20 item 15, 7-89). Controls cabin, entry-step and baggage convenience illumination from the constantly powered CONV bus/5 A CONV LIGHTS breaker (POH 7-61; AMM 24-50 Convenience System). Position approximate.",
});
// Each physical bundle and its particles share the same polyline and tension.
export const ENGINE_SIGNAL: Vec3[] = [
  ENGINE_HARNESS,
  [2.6, ENGINE_HARNESS[1], ENGINE_HARNESS[2]],
  [2.52, 0.019, -0.2],
  [2.52, 0.019, 0.3],
  GEA_71,
];
export const BAT2_CONTROL: Vec3[] = [
  MASTER_SWITCH.bat2,
  [2.26, -0.025, -0.312],
  [2.37, -0.025, -0.31],
  [2.37, -0.12, 0.048],
  [2.25, -0.124, 0.048],
  [2.14, -0.54, 0.048],
  [1.78, -0.57, -0.11],
  ...underSpar(-0.09).reverse(),
  [0.76, -0.61, -0.2],
  [0.23, -0.61, -0.24],
  [0.13, -0.57, -0.318],
  [-0.24, -0.473, -0.323],
  [-0.48, -0.3, -0.32],
  BAT2_RELAY,
];
const wingHarness = (side: number, tip: Vec3): Vec3[] => [
  BREAKER_FEED,
  [1.78, -0.445, -0.098],
  [1.78, -0.55, side * 0.093],
  [1.72, -0.603, side * 0.35],
  ...[0.7, 1.2, 2, 3.3, 3.32, 4.5, 5.5, 5.68, 5.75, 5.78].map((z) => toVec3(wingP(side * z, 0.19))),
  tip,
];
export const WING_HARNESS = { L: wingHarness(-1, LIGHTS.tipL), R: wingHarness(1, LIGHTS.tipR) };

const run = (
  key: string,
  name: string,
  pts: Vec3[],
  note: string,
  system?: "engine" | "lighting",
  groups?: EngineGroup[],
) =>
  part(() => tubeGeo(pts, 0.006, 0.1), system ? ["electrical", system] : ["electrical"], {
    id: "parts.electrical-harness.part.005",
    instance: key,
    groups,
    name,
    color: "#3E3A33",
    note: note + " Routing schematic. Positions and bundle radius approximate.",
    pin: true,
  });
for (const side of ["L", "R"] as const)
  run(
    side === "L" ? "wing.-1" : "wing.1",
    `Wing harness (${side}H)`,
    WING_HARNESS[side],
    "Panel to the combined NAV and STROBE assembly on the fixed wingtip. Separate breakers on NON ESS BUS feed these two lighting circuits (POH 7-51, Figs 7-10 and 7-11).",
    "lighting",
  );
run(
  "tail",
  "Tail harness",
  BAT2_CONTROL,
  "The BAT 2 master controls the local relay beside the battery container aft of FS 222. The separate power cable connects that relay to ESS BUS 1 (POH 7-49, 7-55 and AMM 24-30 p. 5).",
);
run(
  "engine-sensors",
  "Engine sensor harness (firewall → GEA)",
  ENGINE_SIGNAL,
  "Engine sensors through the firewall to the GEA 71/71B behind the MFD (POH 7-36–43, 7-79).",
  "engine",
  ["sensors"],
);
run(
  "bolster",
  "Bolster master switch wiring",
  [
    MASTER_SWITCH.bat1,
    [2.26, -0.025, -0.3],
    [2.37, -0.025, -0.3],
    [2.37, -0.122, -0.34],
    [2.56, -0.14, -0.36],
    MCU_RELAY.bat1,
  ],
  "BAT 1 master to the battery contactor in the MCU (POH 7-55). BAT 2 and AVIONICS operate separate relays.",
);
