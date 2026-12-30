// A landing pad under every arrival. Without one the exhaust sandblasts about 7% of the health off
// everything standing around the touchdown. Pads ask ahead of time and rank above other builds.
const num = (o, k) => Number(o?.[k] || 0);
const PLUME = 0.0643;
export function padPlan(
  t,
  pad,
  { lead = 24, horizon = 60, minLoss = 4e6, free = Infinity } = {},
) {
  const due = {},
    actions = [],
    rank = new Map(),
    bare = [];
  for (const x of Object.values(t.transits || {})) {
    const d = x.arrive_tick - t.tick;
    if (/^ast_/.test(x.to_node || "") && d >= 0 && d <= horizon)
      due[x.to_node] = Math.min(due[x.to_node] ?? Infinity, d);
  }
  const rows = Object.entries(due)
    .filter(([, d]) => d <= lead)
    .map(([node, d]) => {
      const here = Object.values(t.assemblies).filter(
        (a) => a.node_id === node && !a.in_transit && a.health > 0.05,
      );
      return {
        node,
        d,
        here,
        loss:
          PLUME * here.reduce((s, a) => s + num(a, "cost_basis") * a.health, 0),
      };
    })
    .filter((r) => r.loss > minLoss)
    .sort((a, b) => b.loss - a.loss);
  let covered = 0;
  for (const { node, d, here, loss } of rows) {
    const spec = (a) => t.blueprints[a.blueprint_id];
    if (here.some((a) => num(spec(a), "pad_capacity") > 0 && a.health > 0.4)) {
      covered++;
      continue;
    }
    const inv = t.inventories[node] || {},
      label = "RX Pad " + node.slice(4) + "-" + (t.tick + d);
    const kit = Object.values(t.payload_kits || {}).find(
      (k) => k.blueprint_id === pad.id && k.node_id === node && !k.in_transit,
    );
    const local =
      num(inv, "structural_parts") >= pad.fab_parts_t + 0.5 &&
      num(inv, "avionics") >= pad.fab_avionics_t + 0.02 &&
      here.some((a) => num(spec(a), "fab_rate") > 0);
    if (rank.size >= free || (!kit && !local)) {
      bare.push({ node, ticks: d, loss });
      continue;
    }
    actions.push(
      kit
        ? { kind: "deploy_kit", kit_id: kit.id, label }
        : {
            kind: "build_assembly",
            blueprint_id: pad.id,
            node_id: node,
            use_local_fabrication: true,
            label,
          },
      { kind: "set_policy", assembly_id: label, priority: 1 },
    );
    rank.set(label, loss > 5e7 ? 230.6 : 230.3);
  }
  return { actions, rank, covered, bare };
}
// Pads that must not be recycled, worked out from the current state on every call. A keep list held only in
// memory is empty after a restart, and the pad is gone before the next ship arrives. `planned` names rocks
// that more flights will visit even though none is on its way yet.
export function padsInUse(t, planned = []) {
  const busy = new Set(planned);
  for (const x of Object.values(t.transits || {})) busy.add(x.to_node);
  for (const a of Object.values(t.assemblies))
    if (/^RX[EW]-/.test(a.label || "") && !a.in_transit) busy.add(a.node_id);
  return Object.values(t.assemblies)
    .filter(
      (a) =>
        !a.in_transit &&
        a.health > 0.05 &&
        busy.has(a.node_id) &&
        num(t.blueprints[a.blueprint_id], "pad_capacity") > 0,
    )
    .map((a) => a.id);
}
