/** Lightweight study metadata for the picker and static-host route registry. */
export const EIGHTS_ON_PYLONS = {
  id: "eights-on-pylons",
  name: "Eights on Pylons",
  sub: "Ground reference maneuver",
  lead: "Follow a wing sightline from one ground reference to the next and see how wind changes pivotal altitude.",
} as const;

export const MANEUVERS = [EIGHTS_ON_PYLONS] as const;
