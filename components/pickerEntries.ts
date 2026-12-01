import { COMPONENTS, type ComponentEntry } from "@/engines/components";
import { FDR_REPLAYS, type FdrEntry } from "@/fdr";
import { ENGINES } from "@/engines";
import { MANEUVERS } from "@/maneuvers";
import type { EngineSpec } from "@/engines/types";
import { FLEET_INDEX } from "@/lib/fleet-index";
import type { PickerEntry } from "./Picker";

/** An engine's line under its name: model and rated power. */
export const engineSub = (e: EngineSpec) => `${e.model} · ${e.rating.hp} hp`;

/** The engine simulations as picker entries, each a link to its page. */
const engineEntries = (engines: EngineSpec[], current?: string): PickerEntry[] =>
  engines.map((e) => ({
    id: e.id,
    name: e.name,
    sub: engineSub(e),
    current: e.id === current,
    href: `/engines/${e.id}`,
  }));

/** The airplanes as links, for pages that don't load them (the engine pages). */
const airplaneLinks = (): PickerEntry[] => FLEET_INDEX.map((a) => ({ ...a, current: false, href: `/${a.id}` }));

/** The component simulations as picker entries, each a link to its page. */
const componentEntries = (components: readonly ComponentEntry[], current?: string): PickerEntry[] =>
  components.map((c) => ({ ...c, current: c.id === current, href: `/components/${c.id}` }));

/** The flight data replays as picker entries, each a link to its page. */
const replayEntries = (replays: readonly FdrEntry[], current?: string): PickerEntry[] =>
  replays.map((r) => ({ ...r, current: r.id === current, href: `/fdr/${r.id}` }));

/** All study pages use the same sections. Aircraft routes supply their in-place selection actions. */
export const studyGroups = (current: {
  airplanes?: PickerEntry[];
  engine?: string;
  component?: string;
  replay?: string;
  maneuver?: string;
}) => [
  { label: "Airplanes", entries: current.airplanes ?? airplaneLinks() },
  { label: "Engines", entries: engineEntries(ENGINES, current.engine) },
  { label: "Components", entries: componentEntries(COMPONENTS, current.component), compact: true },
  { label: "Flight data", entries: replayEntries(FDR_REPLAYS, current.replay), compact: true },
  {
    label: "Maneuvers",
    entries: MANEUVERS.map((m) => ({ ...m, current: current.maneuver === m.id, href: `/maneuvers/${m.id}` })),
  },
];
