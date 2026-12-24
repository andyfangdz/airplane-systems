/** SR20 G6 storage and airframe fuel distribution; POH 11934-005 and AMM 12137-002 Rev A1. */
import { LatheGeometry, Vector2 } from "three";
import { SELECTOR_X } from "./cabin";
import { mergeGeos } from "@/lib/geometry";
import { V, toVec3, type Vec3 } from "@/lib/math";
import { FW, botY, box, cyl, loft, tubeGeo, wingP, wingSec } from "../geometry";
import { useSR20 } from "../store";
import {
  ACCESS_BAYS,
  BAFFLES,
  FLOAT_ARM,
  STRAINER_CHORDS,
  TAB_DEPTH,
  TANK_CHORD,
  TANK_SPAN,
  accessCover,
  fillerCap,
  floatPose,
  senderPivot,
  wingRib,
} from "../wing-installation";
import { part } from "./catalogue";

const rootBay = ACCESS_BAYS[0];
export const COLLECTOR = (s: number) => toVec3(wingP(s * rootBay.span, rootBay.chord));
export const FLAPPER = (s: number) => toVec3(wingP(s * 0.96, rootBay.chord));
export const TANK_STRAINERS = (s: number): Vec3[] => STRAINER_CHORDS.map((xc) => toVec3(wingP(s * TANK_SPAN[0], xc)));
export const NACA_FUEL_VENT = (s: number) => toVec3(wingP(s * 5.1, 0.45, -1).add(V(0, -0.006, 0)));
/** Vent connections to the tank and collector tops; fraction follows the rendered tank thickness. */
export const tankTop = (s: number, span: number = TANK_SPAN[0]) =>
  toVec3(wingP(s * span, 0.45, 0).lerp(wingP(s * span, 0.45, 1), 0.85));
export const collectorTop = (s: number): Vec3 => {
  return toVec3(wingP(s * rootBay.span, rootBay.chord).lerp(wingP(s * rootBay.span, rootBay.chord, 1), 0.85));
};

[1, -1].forEach((s) => {
  part(() => loft([0.62, rootBay.span, 0.96].map((z) => wingSec(s * z, 0.53, 0.67, 0.85))), ["fuel"], {
    instance: [s],
    id: "parts.fuel.part.001",
    fairing: true,
    name: (s > 0 ? "Right" : "Left") + " collector tank / sump",
    note: "Integral collector at the inboard wing root: about 2.8 gal (10.6 L), within the airplane's stated capacity. Collects sediment/water and retains fuel during uncoordinated maneuvering through a swing-check flapper (AMM 12137-002 Rev A1 28-10 p. 1; POH 11934-005 7-41). Size and station approximate.",
    pin: true,
  });
  part(() => box(0.08, 0.012, 0.12), ["fuel"], {
    instance: [s],
    id: "parts.fuel.naca-fuel-vent.002",
    pos: NACA_FUEL_VENT(s),
    color: "#2F7FE6",
    solidColor: "#2A3036",
    name: "NACA fuel vent",
    note: "Independent vent for each tank, in a lower-wing access panel near the tip. Keeps positive pressure in the tank; blockage can cause decreasing fuel flow, starvation and engine stoppage (POH 11934-005 7-41; AMM 12137-002 Rev A1 28-10 pp. 1–2). Position approximate.",
    ext: true,
    pin: s < 0,
  });
  for (const bay of ACCESS_BAYS) {
    const root = bay.key === "root";
    const panel = (s < 0 ? "LW" : "RW") + bay.number;
    part(() => accessCover(s, bay.span, bay.chord, root), ["fuel", "airframe"], {
      id: "parts.fuel.lower-access-cover",
      instance: [s, bay.key],
      color: "#8B968D",
      solidColor: "#E3E7E4",
      ext: true,
      fairing: true,
      name: root ? "Collector access cover" : "Fuel tank access cover",
      note: `${panel} closes the underside of the ${root ? "root collector" : bay.key + " fuel bay"}.${bay.key === "inboard" ? " The two outlet strainers are reached through this opening." : ""} Cover outlines are approximate (AMM Figs 6-00-7, 28-10-3 and 57-30 p. 1).`,
    });
  }
  part(() => cyl(0.018, 0.012), ["fuel"], {
    instance: [s],
    id: "parts.fuel.tank-drain.003",
    pos: toVec3(wingP(s * ACCESS_BAYS[1].span, ACCESS_BAYS[1].chord, -1)),
    color: "#0B3A80",
    solidColor: "#9AA1A7",
    name: "Tank drain",
    note: "At the integral tank's inboard access panel. One of five fuel drains: two tank, two collector and one gascolator; sample all before every flight (POH 11934-005 7-42, 8-17; AMM 12137-002 Rev A1 28-10 p. 2). Station and dimensions approximate.",
    ext: true,
  });
  const cap = fillerCap(s);
  part(() => cyl(0.045, 0.012), ["fuel"], {
    instance: [s],
    id: "parts.fuel.filler-cap.004",
    pos: cap,
    color: "#2F7FE6",
    solidColor: "#C9CED3",
    name: "Filler cap",
    note: "Forward slope of each wing: 28 gal usable per tank, 56 gal usable total; filling to the tab gives 13 gal usable per side. Viton o-ring; approximately 100 ohm resistive bonding to the airframe (POH 11934-005 7-41, 8-15; AMM 12137-002 Rev A1 28-10 p. 1).",
    ext: true,
  });
  part(
    () =>
      new LatheGeometry(
        [
          [0.035, 0.025],
          [0.035, -0.025],
          [0.038, -0.025],
          [0.038, 0.025],
          [0.035, 0.025],
        ].map(([r, y]) => new Vector2(r, y)),
        24,
      ),
    ["fuel"],
    {
      instance: [s],
      id: "parts.fuel.fuel-filler-neck.005",
      pos: [cap[0], cap[1] - 0.031, cap[2]],
      name: "Fuel filler neck",
      note: "Filler neck with the reduced-fuel tab integrated below the cap. Tab indicates 13.0 gal usable (49.2 L) per tank (POH 11934-005 7-41; AMM 12137-002 Rev A1 28-10 p. 1). Neck size and tab height illustrative.",
      fairing: true,
    },
  );
  part(() => box(0.025, 0.004, 0.028), ["fuel"], {
    instance: [s],
    id: "parts.fuel.reduced-fuel-tab.006",
    pos: [cap[0] + 0.025, cap[1] - TAB_DEPTH, cap[2]],
    name: "Reduced-fuel tab",
    note: "Visible below the filler: 13 gal usable per side, 26 gal usable total in all flight conditions. This is a servicing level, not a separate reserve tank (POH 11934-005 7-41; AMM 12137-002 Rev A1 28-10 p. 1). Tab size and height illustrative.",
    pin: s < 0,
  });
  part(() => cyl(0.018, 0.012), ["fuel"], {
    instance: [s],
    id: "parts.fuel.collector-drain.007",
    pos: toVec3(wingP(s * rootBay.span, rootBay.chord, -1)),
    solidColor: "#9AA1A7",
    name: "Collector drain",
    note: "Flush drain at the collector's low point. Push inward with the sampler to check for water and sediment. One of five fuel drains (POH 11934-005 7-42, 8-17; AMM 12137-002 Rev A1 28-10 pp. 1–2). Size and position approximate.",
    ext: true,
    pin: s < 0,
  });
  TANK_STRAINERS(s).forEach((pos, i) =>
    part(() => cyl(0.022, 0.075, "z"), ["fuel"], {
      id: "parts.fuel.tank-outlet-strainer.008",
      instance: [s, i === 0 ? "forward" : "aft"],
      pos,
      name: "Tank outlet strainer",
      note: "One of two 1/16-inch mesh stainless-steel strainers at the tank's inboard-rib ports. Accessible through the inboard tank cover; filters gravity feed toward the collector (AMM 12137-002 Rev A1 28-10 p. 1). Shape, spacing and size approximate.",
      pin: i === 0 && s < 0,
    }),
  );
  part(() => cyl(0.026, 0.06, "z"), ["fuel"], {
    instance: [s],
    id: "parts.fuel.flapper-valve.009",
    pos: FLAPPER(s),
    name: "Flapper valve",
    note: "Swing-check assembly between tank and collector: retains collector fuel during uncoordinated maneuvering (POH 11934-005 7-41; AMM 12137-002 Rev A1 28-10 p. 1). No separate return-to-tank circuit is modelled for the Lycoming IO-390. Position and dimensions approximate.",
    pin: s > 0,
  });
  BAFFLES.forEach(({ key, z }, i) => {
    part(() => wingRib(s * z, ...TANK_CHORD, "baffle"), ["fuel", "airframe"], {
      id: "parts.fuel.fuel-baffle-rib.010",
      instance: [s, key],
      name: "Fuel baffle rib",
      color: "#AA9770",
      note: "Two ribs divide each wet tank into three communicating bays. The openings let fuel move inboard while the ribs limit slosh. Opening shape and size are illustrative (AMM 28-10 p. 1, Fig 6-00-7).",
      pin: i === 0 && s > 0,
    });
  });
  TANK_SPAN.forEach((_, i) => {
    const outboard = i === 1;
    const inward = outboard ? -s : s;
    const pivot = senderPivot(s, outboard);
    const end = outboard ? "outboard" : "inboard";
    part(() => cyl(0.035, 0.016, "z"), ["fuel"], {
      id: "parts.fuel.part.011",
      instance: [s, end],
      pos: pivot,
      name: outboard ? "Fuel quantity sensor (outboard)" : "Fuel quantity sensor (inboard)",
      note: `Float-type sender on the ${i === 0 ? "inboard" : "outboard"} fuel rib, two per tank. Sends measured level to GEA 71; the independent totalizer instead integrates fuel flow from its pilot-entered starting quantity. 5 A FUEL QTY on MAIN BUS 1 per POH Hour Meters; AMM says 3 A, so the POH governs (POH 11934-005 7-44–7-45, 7-95; AMM 12137-002 Rev A1 28-40 pp. 1–2, Fig 28-40-2 p. 10). The arm pivots with the illustrated liquid level. Arm travel and dimensions are approximate.`,
      pin: s < 0,
    });
    const angle = floatPose(s, outboard);
    part(
      () =>
        mergeGeos([
          tubeGeo([V(0, 0, 0), V(0.01, 0, inward * 0.07), V(0, 0, inward * FLOAT_ARM)], 0.003),
          cyl(0.014, 0.056, "x").translate(0, 0, inward * FLOAT_ARM),
        ]),
      ["fuel"],
      {
        id: "parts.fuel.quantity-float",
        instance: [s, end],
        name: "Fuel sender float arm",
        pos: pivot,
        color: "#D9A54E",
        note: "The float follows fuel in its own bay. Wing dihedral places the outboard sender higher than the inboard sender. Travel stops are schematic (POH 7-44, AMM 28-40 Fig 28-40-2).",
        anim: (mesh) => {
          const { qL, qR } = useSR20.getState().s.fuel;
          mesh.rotation.x = angle((s < 0 ? qL : qR) / 28);
        },
      },
    );
  });
});

// Keep the three fuel line ends at the cabin selector. Engine fuel hardware is registered in engine.ts.
export const FUEL_SELECTOR: Vec3 = [SELECTOR_X, -0.28, 0];
export const FUEL_PUMP: Vec3 = [FW + 0.07, -0.43, 0.22];
export const GASCOLATOR: Vec3 = [FW + 0.09, -0.52, 0.08];
export const FIREWALL_FUEL: Vec3 = [FW - 0.035, -0.6, 0.15];
export const DRAIN_MANIFOLD: Vec3 = [FW + 0.07, -0.61, 0];
export const GASCOLATOR_DRAIN: Vec3 = [FW + 0.07, botY(FW + 0.07) - 0.008, 0];
export const INDUCTION_DRAIN_CHECK: Vec3 = [3.07, -0.47, 0];
part(() => box(0.1, 0.08, 0.1), ["fuel"], {
  id: "parts.fuel.electric-boost-pump.012",
  pos: FUEL_PUMP,
  name: "Electric boost pump",
  note: "Forward side of firewall. Single-speed: continuous 23 psi boost for priming, hot-fuel vapor suppression and emergency engine-pump backup. 28 VDC through 5 A FUEL PUMP on MAIN BUS 2 (POH 11934-005 7-42; AMM 12137-002 Rev A1 28-20 p. 1, Fig 28-20-2 p. 9). Position and dimensions approximate.",
  pin: true,
});
part(() => cyl(0.045, 0.1), ["fuel"], {
  id: "parts.fuel.gascolator.013",
  pos: GASCOLATOR,
  pinOffset: -10,
  name: "Gascolator",
  note: "Forward firewall, downstream of electric pump and upstream of engine pump: 100–140 micron filtration, 4.9 fl oz (144.89 mL) bowl. Bowl drains through a tube to the preflight drain valve. Clean filtration screen after the first 25 hours, then every 50 hours or as conditions dictate (AMM 12137-002 Rev A1 28-20 p. 1, Fig 28-20-1 p. 5; POH 11934-005 8-16). Station and dimensions approximate.",
  pin: true,
});
part(() => cyl(0.028, 0.045), ["fuel"], {
  id: "parts.fuel.gascolator-filter-screen.014",
  pos: [GASCOLATOR[0], GASCOLATOR[1] + 0.015, GASCOLATOR[2]],
  name: "Gascolator filter screen",
  note: "Removable screen retained in the gascolator base, above the sump bowl. 100–140 micron filtration; retaining ring and bowl o-ring shown separately in AMM Fig 28-20-1 (AMM 12137-002 Rev A1 28-20 pp. 1, 3–5). Shape and size illustrative.",
});
part(() => box(0.18, 0.16, 0.18), ["fuel"], {
  id: "parts.fuel.selector-valve-enclosure.015",
  pos: [SELECTOR_X, -0.36, 0],
  name: "Selector valve enclosure",
  note: "Vented and drained enclosure around cabin fittings isolates selector leakage from the cabin; selector permits only LEFT, RIGHT or OFF, with positive detents and a lift release for OFF (POH 11934-005 7-42; AMM 12137-002 Rev A1 28-00 p. 1, 28-20 pp. 1–2). Body and station approximate.",
  fairing: true,
  pin: true,
});
part(() => box(0.05, 0.14, 0.18), ["fuel"], {
  id: "parts.fuel.firewall-fuel-enclosure.016",
  pos: FIREWALL_FUEL,
  name: "Firewall fuel enclosure",
  note: "Aft-side firewall enclosure prevents fuel leaking from cabin fittings into the cabin. Cabin fittings are vented and drained (AMM 12137-002 Rev A1 28-00 p. 1, 28-20 p. 2). Shape and station approximate; supply passes through this enclosure.",
  fairing: true,
  pin: true,
});
part(() => cyl(0.02, 0.09), ["fuel", "engine"], {
  id: "parts.fuel.drain-manifold.017",
  pos: DRAIN_MANIFOLD,
  name: "Drain manifold",
  note: "Bottom centre of firewall: receives electric-pump, gascolator, engine-pump and induction-plenum drain hoses (AMM 12137-002 Rev A1 28-20 p. 2). The drain plumbing is drawn static; it is not a continuously flowing fuel supply. Position and size approximate.",
  pin: true,
});
part(() => cyl(0.013, 0.025), ["fuel"], {
  id: "parts.fuel.gascolator-drain.018",
  pos: GASCOLATOR_DRAIN,
  solidColor: "#9AA1A7",
  name: "Gascolator drain",
  note: "One of five sampling drains. Exits lower engine cowl just forward of firewall near centreline; connected to gascolator bowl by drain tube (POH 11934-005 7-42, 8-17; AMM 12137-002 Rev A1 Fig 28-20-1 p. 5). Shape and placement approximate.",
  ext: true,
  pin: true,
});
part(() => cyl(0.012, 0.035), ["fuel", "engine"], {
  id: "parts.fuel.induction-drain-check-valve.019",
  pos: INDUCTION_DRAIN_CHECK,
  name: "Induction drain check valve",
  note: "On the induction plenum drain: closes when manifold pressure is below ambient to prevent loss of manifold pressure; drain hose leads to firewall drain manifold (AMM 12137-002 Rev A1 28-20 p. 2). Position and dimensions approximate.",
});
