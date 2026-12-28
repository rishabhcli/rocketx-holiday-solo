// Conflicts between orders in one batch. Several planners write to the same batch, and one of them can
// quietly cancel what another needs.
const control = (x) =>
  x.kind === "bind_site_autonomy" || x.kind === "set_policy";
// Fuel storing puts workshops to rest by taking their control orders out of the batch. A workshop that was
// called up to build ships has to stay in it, or the fuel is ready and there is nothing to put it in.
// `awake` holds the ids the launch planner woke this tick.
export function rest(actions, resting, awake = new Set()) {
  const stop = new Set([...resting].filter((id) => !awake.has(id)));
  return {
    actions: actions.filter((x) => !(control(x) && stop.has(x.assembly_id))),
    resting: stop,
  };
}
export const poweredWorkshop = (t, node) =>
  Object.values(t.assemblies).some(
    (a) =>
      a.node_id === node &&
      !a.in_transit &&
      a.health > 0.05 &&
      a.policy?.enabled !== false &&
      (a.last_power_ratio ?? 1) > 0.2 &&
      Number(t.blueprints[a.blueprint_id]?.fab_rate || 0) > 0,
  );
// A local build on a rock without a powered workshop is always refused. If it is only dropped after slots
// were handed out, it wastes a slot every time it is asked for. So it goes before that, and the rock is
// left alone for `wait` ticks. `tried` maps a node to the tick it was last refused; keep it between calls.
export function buildable(t, actions, tried = {}, { wait = 30 } = {}) {
  const next = { ...tried },
    memo = new Map(),
    dropped = new Set();
  const blocked = (node) => {
    if (!memo.has(node)) {
      const waiting = t.tick - (next[node] ?? -Infinity) < wait;
      const none = !waiting && !poweredWorkshop(t, node);
      if (none) next[node] = t.tick;
      memo.set(node, waiting || none);
    }
    return memo.get(node);
  };
  const kept = actions.filter((x) => {
    if (x.kind !== "build_assembly" || !x.use_local_fabrication) return true;
    if (!blocked(x.node_id)) return true;
    if (x.label) dropped.add(x.label);
    return false;
  });
  return {
    actions: kept.filter((x) => !dropped.has(x.assembly_id)),
    dropped: [...dropped],
    tried: next,
  };
}
