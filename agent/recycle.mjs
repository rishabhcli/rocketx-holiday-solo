// What may be recycled. Every assembly takes a slot, so idle ones go, but two mistakes are expensive: the
// only workshop on a rock where ships are waiting, and a ship that still has somewhere to be.
const isShip = (a) => /^RX[EW]-/.test(a.label || "");
const strength = (t, a) =>
  Number(t.blueprints[a.blueprint_id]?.fab_rate || 0) * a.unit_count;
// Without a workshop nobody can lay the pad a ship leaves from, or repair the ship. True when `a` is the
// last working one on its rock and a ship stands there or is on its way.
export function lastWorkshop(t, a) {
  if (!(strength(t, a) > 0)) return false;
  const here = Object.values(t.assemblies).filter(
    (x) => x.node_id === a.node_id && !x.in_transit,
  );
  if (here.some((x) => x.id !== a.id && x.health > 0.3 && strength(t, x) >= 1))
    return false;
  return (
    here.some(isShip) ||
    Object.values(t.transits || {}).some((x) => x.to_node === a.node_id)
  );
}
// Ships on the ground that no mission names any more. `seen` maps an id to the tick it was first noticed.
// The wait is long, because a planner may only be between two trips. A rock behind the Sun is skipped.
export const abandoned = (t, missions, seen, { after = 8000 } = {}) =>
  Object.values(t.assemblies).filter(
    (a) =>
      isShip(a) &&
      !a.in_transit &&
      a.link_tier !== "occluded_blackout" &&
      !missions.has(a.label) &&
      t.tick - (seen[a.id] ?? t.tick) > after,
  );
