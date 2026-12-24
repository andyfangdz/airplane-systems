/**
 * Declarative part catalogue shared by every airplane.
 * Geometry is built lazily (browser only). Positions are in airplane coordinates unless the
 * part has a `parent`, in which case they are relative to that moving group.
 */
import type * as THREE from "three";
import { loft, type Ring } from "./geometry";
import { sidePaintUV, type PaintBox } from "./livery";
import { V, toVec3, type Vec3 } from "./math";
import type { Chan, SysId } from "./systems";

/**
 * Study-group ids an airplane registers by declaration merging (the SR22T's come from `ENGINE_GROUPS` in
 * aircraft/sr22t/engine-groups.ts), so a mistyped `groups` tag is a type error.
 */
export interface StudyGroups {}
export type StudyGroup = keyof StudyGroups & string;

/** Geometry is built once per spec and kept: the scene and a progressive build share it. */
const geoCache = new WeakMap<object, THREE.BufferGeometry>();
export function specGeo(spec: { geo: () => THREE.BufferGeometry }) {
  let g = geoCache.get(spec);
  if (!g) {
    g = spec.geo();
    geoCache.set(spec, g);
  }
  return g;
}

/** Use `g`, built elsewhere (a worker) by `spec.geo`'s own code, as `spec`'s geometry, unless it has one already. */
export function primeGeo(spec: { geo: () => THREE.BufferGeometry }, g: THREE.BufferGeometry) {
  if (geoCache.has(spec)) return false;
  geoCache.set(spec, g);
  return true;
}

/**
 * Test-only hook: a test setup may set `globalThis.__geometrySource` to substitute shell and surface geometry factories
 * as they register (tests/setup/geometry-cache.ts). A global, so the setup imports nothing a test might mock.
 */
type GeometrySource = (geo: () => THREE.BufferGeometry) => () => THREE.BufferGeometry;
const factories = new WeakMap<() => THREE.BufferGeometry, () => THREE.BufferGeometry>();
const sourced = (geo: () => THREE.BufferGeometry) => {
  const g = (globalThis as { __geometrySource?: GeometrySource }).__geometrySource?.(geo);
  if (!g) return geo;
  factories.set(g, geo);
  return g;
};
/** The factory a spec registered with, under any test substitution: for identity checks such as isFuselage. */
export const factoryOf = (spec: { geo: () => THREE.BufferGeometry }) => factories.get(spec.geo) ?? spec.geo;

/** Rejects a `groups` tag outside `allowed` at registration, for specs the types don't reach (casts, JSON). */
export function checkGroups(id: string, groups: readonly string[] | undefined, allowed: readonly string[]) {
  const bad = groups?.find((group) => !allowed.includes(group));
  if (bad !== undefined)
    throw new Error(`${id}: unknown group "${bad}" in its groups tag; use ${allowed.join(", ")}, or [] for core`);
}

/** Per-frame hook for parts that animate or change material with the sim (t = clock seconds). */
export type PartAnim = (mesh: THREE.Mesh, t: number) => void;

export interface PartSpec {
  id: string;
  /** Installation equipment identity. Several submeshes can represent one item of equipment. */
  equipment?: string;
  geo: () => THREE.BufferGeometry;
  sys: SysId[];
  name?: string;
  note?: string;
  /** Gets a label pin in its systems' views (first part of each name only). */
  pin?: boolean;
  /** Show the label pin only in these system views (it still appears in every pinned system's "tap to locate" list). */
  pinIn?: SysId[];
  /** Length (px) of the line from the part to its label: 10 above by default, negative hangs the label below the part. */
  pinOffset?: number;
  /** Intentionally outside the skin (gear, antennas, probes…). */
  ext?: boolean;
  color?: string;
  /** Physical finish in solid mode, keeping the study colour for x-ray. */
  solidColor?: string;
  /** Physical paint/glazing in solid mode, still subject to focus and walk dimming. */
  solidMaterial?: () => THREE.MeshStandardMaterial;
  pos?: Vec3;
  rot?: Vec3;
  scale?: Vec3;
  /** Moving group this part rides on (e.g. "surf:elevR", "blade:0"); the airplane's Model renders it. */
  parent?: string;
  anim?: PartAnim;
  /** Animation mutates geometry or owns its replacement: keep procedural metadata; release replacements on unmount. */
  dynamicGeo?: boolean;
  /** Optional equipment: while this returns false the part is left out of `partsFor` and `pinned` (scene, pins, lists). */
  fitted?: () => boolean;
  /** Optional study-group memberships (e.g. the SR22T engine groups); `[]` is core. */
  groups?: StudyGroup[];
  /** Sits behind trim that isn't modelled in full. Shown in X-ray, or when chosen, but not in the finished cabin. */
  concealed?: boolean;
  /** Window glass: dark from outside, clear from the cabin when X-ray is off. */
  glazing?: boolean;
  /** Translucent plate (bulkheads, firewalls). */
  plate?: boolean;
  /**
   * Cover over other modelled parts (wheel pants, heater shrouds, rear windows, pedestals): in X-ray it ghosts like the skin —
   * rim-lit in the overview, tinted with its first system's colour in its own systems' views — and picks like the skin, so what
   * it covers stays visible and hoverable. Solid when X-ray is off.
   */
  fairing?: boolean;
  /** Flight-control channel(s) this part belongs to (for the channel focus view). */
  chan?: Chan[];
}

// X-ray and system views color parts by system. A finished airplane shows bare metal, black boxes and grey ducts instead.
const FINISHES: Record<string, string> = Object.fromEntries(
  (
    [
      [
        "#8C959C",
        "#7C57CF #9F85E6 #8B75AD #B9A3F0 #4F3D8F #3A9448 #2F7FE6 #4883B5 #0B3A80 #B85A2A #C68FB9 #E0B040 #899AA5",
      ],
      ["#4A5157", "#149C94 #62A59B #3E7FA8 #6EC9E6 #E0522B"],
      ["#5A6168", "#D9960F #C9922C"],
      ["#2F353A", "#C8399F"],
      ["#7E878E", "#3D5A73 #5C6E7E #718999 #708796 #698278 #94A7AF"],
    ] as const
  ).flatMap(([finish, colors]) => colors.split(" ").map((color) => [color, finish])),
);

/** The color of a part with X-ray off, or undefined when it keeps its study color. */
export const solidFinish = (p: Pick<PartSpec, "color" | "solidColor" | "ext" | "sys">) =>
  p.solidColor ??
  (p.color === undefined
    ? "#8C959C"
    : p.ext && p.color.toUpperCase() === "#C8399F"
      ? "#E3E6E8" // antennas
      : FINISHES[p.color.toUpperCase()]);

export interface ShellSpec {
  id: string;
  geo: () => THREE.BufferGeometry;
  name: string;
  note: string;
  /** Painter for the solid-mode skin texture (needs UVs on the geometry). */
  skin?: () => THREE.Texture;
  finish?: "polished" | "red" | "graphite";
  /** Fuselage paint: from inside, its windows are clear and the rest is plain trim. */
  cabin?: boolean;
}

/** Control surface hinged at `pivot` about `axis`; its geometry is already hinge-relative. */
export interface SurfaceSpec {
  key: string;
  geo: () => THREE.BufferGeometry;
  pivot: Vec3;
  axis: Vec3;
  sys: SysId[];
  name: string;
  note: string;
  chan?: Chan[];
  /** Paint stays attached to the moving geometry in solid mode. */
  skin?: () => THREE.Texture;
}

/** Pipe / wire / duct / cable with moving particles. */
export interface FlowSpec {
  key: string;
  /** Installation connection identity; points below are only its visual routing. */
  connection?: string;
  pts: (Vec3 | THREE.Vector3)[];
  sys: SysId[];
  name?: string;
  note?: string;
  color?: string;
  /** Particle colour (defaults to `color`, then the system colour). */
  pcolor?: string;
  r?: number;
  /** false = particles only, no pipe. */
  tube?: boolean;
  count?: number;
  size?: number;
  tension?: number;
  /** Runs outside the skin. Every other line is behind trim and panels, so only X-ray shows it. */
  ext?: boolean;
  /** Runs just inside an opening in the skin: its markers are left out of the solid overview, where they look like a part. */
  inOpening?: boolean;
  chan?: Chan[];
  /** Optional study-group memberships, as on `PartSpec`. */
  groups?: StudyGroup[];
}

/** Channel from a surface/cable key prefix: elev…/el… → elevator, ail… → aileron, rud… → rudder. */
export const chanOfKey = (k: string): Chan[] | undefined =>
  k.startsWith("elev") || k.startsWith("el")
    ? ["elevator"]
    : k.startsWith("ail")
      ? ["aileron"]
      : k.startsWith("rud")
        ? ["rudder"]
        : undefined;

export type InstanceKey = string | number | boolean | null | undefined | readonly InstanceKey[];
type PartOpts = Omit<PartSpec, "id" | "geo" | "sys"> & {
  /** Authored local identity, independent of display wording and registration order. */
  id: string;
  /** Explicit identity of a repeated declaration's instance (side, station, channel or mechanism key). */
  instance?: InstanceKey;
};

/** Fitted, visible parts of a cached list; preserve the list when no filtering is needed. */
const visibleOnly = (l: PartSpec[], hidden?: (spec: PartSpec) => boolean) =>
  hidden || l.some((p) => p.fitted) ? l.filter((p) => (!p.fitted || p.fitted()) && !hidden?.(p)) : l;

/**
 * Per-view label lists, by part name, for views that would otherwise pile labels up. In quiet/narrow lists, names that
 * match no pinned part of the view are reported in development. Priority names are checked by airplane tests.
 */
export interface LabelLists {
  /** Pins that win overlaps in a view, in listed order, before the normal home-system/catalogue ranking. */
  priority?: Partial<Record<SysId, string[]>>;
  /** Pinned parts that stay in a view's "tap to locate" list but carry no label pin there. */
  quiet?: Partial<Record<SysId, string[]>>;
  /** Phone layout: allow only the listed labels in configured views. Other views keep their normal policy. */
  narrow?: Partial<Record<SysId, string[]>>;
}

/** Collects one airplane's parts, shells and control surfaces. Methods are bound, so they can be destructured. */
export class Catalogue {
  readonly parts: PartSpec[] = [];
  readonly shells: ShellSpec[] = [];
  readonly surfaces: SurfaceSpec[] = [];
  private identities = new Set<string>();
  private byParent = new Map<string, PartSpec[]>();
  private pins = new Map<SysId, PartSpec[]>();
  private pinIds = new Map<string, Set<string>>();
  private visible: ReadonlySet<PartSpec> | null = null;
  private visibilityListeners = new Set<() => void>();

  /** Stable external-store snapshot for React's fitted-part and study-filter consumers. */
  visibleSnapshot = (): ReadonlySet<PartSpec> => (this.visible ??= new Set(visibleOnly(this.parts, this.hidden)));
  subscribeVisibility = (notify: () => void) => {
    this.visibilityListeners.add(notify);
    return () => {
      this.visibilityListeners.delete(notify);
    };
  };
  private invalidateVisibility = () => {
    this.visible = null;
    this.visibilityListeners.forEach((notify) => notify());
  };

  /** Bind each mutable input of fitted/hidden predicates to an explicit visibility subscription. */
  trackVisibility<T>(
    store: { getState: () => T; subscribe: (listener: (state: T) => void) => () => void },
    select: (state: T) => unknown,
  ) {
    let previous = select(store.getState());
    return store.subscribe((state) => {
      const next = select(state);
      if (!Object.is(previous, next)) {
        previous = next;
        this.invalidateVisibility();
      }
    });
  }

  /** `paintSkin`: the airplane's painter for the solid-mode skin of shells added with `skin` true; `groupIds`: the
   * study-group ids `part()` accepts in a `groups` tag (others throw). */
  constructor(
    readonly prefix: string,
    readonly labels: LabelLists = {},
    private readonly paintSkin?: () => THREE.Texture,
    private readonly hidden?: (spec: PartSpec) => boolean,
    private readonly groupIds?: readonly string[],
  ) {}

  private identity(authored: string, instance?: InstanceKey) {
    if (!authored || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(authored))
      throw new Error(`${this.prefix}: invalid authored identity ${authored}`);
    const instanceKey = (value: InstanceKey): unknown => {
      if (typeof value === "number" && !Number.isFinite(value))
        throw new Error(`${this.prefix}: non-finite instance key`);
      return Array.isArray(value) ? value.map(instanceKey) : [typeof value, value];
    };
    const suffix = instance === undefined ? "" : `@${encodeURIComponent(JSON.stringify(instanceKey(instance)))}`;
    const id = `${this.prefix}/${authored}${suffix}`;
    if (this.identities.has(id)) throw new Error(`${this.prefix}: duplicate catalogue identity ${id}`);
    this.identities.add(id);
    return id;
  }

  /** Resolve semantic references without depending on labels. Local and fully qualified IDs are accepted. */
  byId = (id: string): PartSpec | ShellSpec | undefined => {
    const full = id.startsWith(`${this.prefix}/`) ? id : `${this.prefix}/${id}`;
    return this.parts.find((part) => part.id === full) ?? this.shells.find((shell) => shell.id === full);
  };

  /** Stable compiler input. Rendering keeps declaration order; artifact identity never depends on that order. */
  assembly = () => ({
    parts: [...this.parts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    shells: [...this.shells].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    surfaces: [...this.surfaces].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
  });

  part = (geo: () => THREE.BufferGeometry, sys: SysId[], o: PartOpts) => {
    if (this.groupIds) checkGroups(`${this.prefix}/${o.id}`, o.groups, this.groupIds);
    const { id, instance, ...options } = o;
    const spec: PartSpec = { id: this.identity(id, instance), geo, sys, ...options };
    this.parts.push(spec);
    this.byParent.clear();
    this.pins.clear();
    this.pinIds.clear();
    this.invalidateVisibility();
    return spec;
  };

  /** A skin shell; `skin` true paints it with the catalogue's `paintSkin` in solid mode (or pass a painter). */
  shell = (
    geo: () => THREE.BufferGeometry,
    name: string,
    note: string,
    skin: boolean | (() => THREE.Texture) = false,
    id: string,
    instance?: InstanceKey,
  ) => {
    const spec: ShellSpec = {
      id: this.identity(id, instance),
      geo: sourced(geo),
      name,
      note,
      skin: skin === true ? this.paintSkin : skin || undefined,
      cabin: name === "Fuselage" || undefined,
    };
    this.shells.push(spec);
    return spec;
  };

  surface = (spec: SurfaceSpec) => {
    this.surfaces.push({ chan: chanOfKey(spec.key), ...spec, geo: sourced(spec.geo) });
    return spec;
  };

  /**
   * Control surface lofted through `secs` (airplane coordinates) and hinged on the line from `a` to `b`: the geometry is
   * moved to be hinge-relative and the axis points from `a` to `b`.
   */
  loftSurface = (
    key: string,
    secs: () => Ring[],
    a: THREE.Vector3,
    b: THREE.Vector3,
    sys: SysId[],
    name: string,
    note: string,
    paint?: { box: PaintBox; skin: () => THREE.Texture },
  ) =>
    this.surface({
      key,
      pivot: toVec3(a),
      axis: toVec3(b.clone().sub(a).normalize()),
      sys,
      name,
      note,
      skin: paint?.skin,
      geo: () => {
        const raw = loft(secs());
        const g = paint ? sidePaintUV(raw, paint.box) : raw;
        g.translate(-a.x, -a.y, -a.z);
        return g;
      },
    });

  surfacePivot = (key: string) => this.surfaces.find((s) => s.key === key)!.pivot;

  /** A part riding on control surface `key`, placed at `world` (airplane coordinates); its channel follows the key. */
  onSurface = (
    key: string,
    world: THREE.Vector3 | Vec3,
    geo: () => THREE.BufferGeometry,
    o: PartOpts & { sys?: SysId[] },
  ) => {
    const pv = this.surfacePivot(key),
      w = Array.isArray(world) ? V(...world) : world;
    return this.part(geo, o.sys || ["controls"], {
      chan: chanOfKey(key),
      ...o,
      parent: "surf:" + key,
      pos: [w.x - pv[0], w.y - pv[1], w.z - pv[2]],
    });
  };

  /** Parts riding on a moving group (or the fixed airframe when parent is undefined). */
  partsFor = (parent?: string, visible?: ReadonlySet<PartSpec>) => {
    const k = parent ?? "";
    let l = this.byParent.get(k);
    if (!l) {
      l = this.parts.filter((p) => (p.parent ?? "") === k);
      this.byParent.set(k, l);
    }
    return visible ? l.filter((part) => visible.has(part)) : visibleOnly(l, this.hidden);
  };

  /** Unique pinned, named parts for a system (labels and "tap to locate" lists). */
  pinned = (sys: SysId, visible?: ReadonlySet<PartSpec>) =>
    visible ? this.allPinned(sys).filter((part) => visible.has(part)) : visibleOnly(this.allPinned(sys), this.hidden);

  /** `pinned` with unfitted equipment included, so cached label ids survive an equipment change. */
  private allPinned(sys: SysId) {
    let l = this.pins.get(sys);
    if (!l) {
      const seen = new Set<string>();
      l = this.parts.filter(
        (p) => p.pin && p.name && p.sys.includes(sys) && !seen.has(p.name) && (seen.add(p.name), true),
      );
      this.pins.set(sys, l);
    }
    return l;
  }

  /** Does this part carry the label pin in the given system view? (`pin`, `pinIn`, then the airplane's label lists.) */
  isPinned = (spec: PartSpec, sys: SysId, narrow = false) => {
    const nar = narrow && this.labels.narrow?.[sys] !== undefined,
      key = nar ? sys + ":narrow" : sys;
    let s = this.pinIds.get(key);
    if (!s) {
      const pinned = this.allPinned(sys),
        quiet = this.labels.quiet?.[sys] ?? [],
        only = nar ? (this.labels.narrow?.[sys] ?? []) : null;
      if (process.env.NODE_ENV !== "production") {
        const names = new Set(pinned.flatMap((p) => [p.name, p.id, p.id.slice(this.prefix.length + 1)]));
        for (const n of [...quiet, ...(only ?? [])])
          if (!names.has(n))
            console.warn(
              `${this.prefix}: label list for "${sys}" names "${n}", which is not a pinned part of that view`,
            );
      }
      s = new Set(
        pinned
          .filter((p) => {
            const matches = (list: string[]) =>
              list.some((id) => id === p.name || id === p.id || `${this.prefix}/${id}` === p.id);
            return (!p.pinIn || p.pinIn.includes(sys)) && (only ? matches(only) : !matches(quiet));
          })
          .map((p) => p.id),
      );
      this.pinIds.set(key, s);
    }
    return s.has(spec.id);
  };
}
