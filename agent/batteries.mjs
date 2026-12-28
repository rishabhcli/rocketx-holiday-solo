// Battery guard. A finished block arrives with empty batteries and lives on whatever the grid of its rock
// has to spare. Where every battery there is already low, the new block freezes before it ever charges, so
// nothing new goes up until the rock holds a quarter of its capacity again.
const finished = (b) => /^RX Value/.test(b?.name || "");
const onRock = (id) => /^ast_/.test(id || "");
export function charge(t, node) {
  let stored = 0,
    capacity = 0;
  for (const a of Object.values(t.assemblies)) {
    if (a.node_id !== node || a.in_transit) continue;
    // Ships carry their own batteries, and a rock behind the Sun sends no reading at all.
    if (/^RX[EW]-/.test(a.label || "") || a.link_tier === "occluded_blackout")
      continue;
    const b = t.blueprints[a.blueprint_id];
    if (!b) continue;
    stored += Number(a.battery_kwh || 0);
    capacity += (b.battery_capacity_kwh || 0) * a.unit_count;
  }
  return { stored, capacity, share: capacity ? stored / capacity : 1 };
}
// Takes one planned batch and returns it without the blocks a cold rock could not keep warm. Orders that
// belong to a dropped block (its program, its policy, its growth) go with it.
export function holdBuilds(
  t,
  actions,
  { floor = 0.25, minCapacity = 1e5 } = {},
) {
  const memo = new Map();
  const low = (node) => {
    if (!memo.has(node)) {
      const c = charge(t, node);
      memo.set(node, c.capacity > minCapacity && c.share < floor);
    }
    return memo.get(node);
  };
  const dropped = new Set(),
    held = [];
  const kept = actions.filter((x) => {
    if (x.kind === "build_assembly") {
      if (x.packed || !onRock(x.node_id)) return true;
      if (!finished(t.blueprints[x.blueprint_id]) || !low(x.node_id))
        return true;
      if (x.label) dropped.add(x.label);
      held.push(x.node_id);
      return false;
    }
    if (x.kind === "expand_facility") {
      const a = t.assemblies[x.assembly_id];
      if (a && finished(t.blueprints[a.blueprint_id]) && low(a.node_id)) {
        held.push(a.node_id);
        return false;
      }
    }
    return true;
  });
  return {
    actions: kept.filter((x) => !dropped.has(x.assembly_id)),
    held,
  };
}
