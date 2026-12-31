// A landing pad under every arrival. Without one the exhaust sandblasts about 7% of the health off
// everything standing around the touchdown. Pads ask ahead of time and rank above other builds.
const num = (o, k) => Number(o?.[k] || 0);
const PLUME = 0.0643;
// A pad needs at least one whole builder. A single rig that has worn down no longer counts as one.
const WHOLE = 0.995;
const hands = (t, a) =>
  num(t.blueprints[a.blueprint_id], "fab_rate") * a.unit_count;
export function padPlan(
  t,
  pad,
  {
    lead = 24,
    horizon = 60,
    minLoss = 4e6,
    free = Infinity,
    dusk = {},
    light = null, // blueprint of a smaller pad for rocks that cannot afford the full one
  } = {},
) {
  const due = {},
    actions = [],
    rank = new Map(),
    bare = [];
  for (const x of Object.values(t.transits || {})) {
    const d = x.arrive_tick - t.tick;
    if (!/^ast_/.test(x.to_node || "") || d < 0) continue;
    // A rock behind the Sun takes no orders, so its pad has to be asked for before it goes dark. `dusk` maps
    // a node to the tick that happens.
    const dark = dusk[x.to_node] - t.tick - 6;
    const by = dark > -6 && dark < d ? Math.max(0, dark) : d;
    if (by > horizon) continue;
    if (!due[x.to_node] || by < due[x.to_node].by)
      due[x.to_node] = { by, d };
  }
  const rows = Object.entries(due)
    .filter(([, x]) => x.by <= lead)
    .map(([node, { d }]) => {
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
    const affordable = (b) =>
      num(inv, "structural_parts") >= b.fab_parts_t + 0.5 &&
      num(inv, "avionics") >= b.fab_avionics_t + 0.02;
    const local =
      here.some((a) => hands(t, a) * a.health >= WHOLE) &&
      [pad, light].find((b) => b && affordable(b));
    if (rank.size >= free || (!kit && !local)) {
      bare.push({ node, ticks: d, loss });
      continue;
    }
    actions.push(
      kit
        ? { kind: "deploy_kit", kit_id: kit.id, label }
        : {
            kind: "build_assembly",
            blueprint_id: local.id,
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
// Gets a rock's builders ready before a pad is needed. Where no whole one is left, a worn rig repairs itself
// if there is material for it, otherwise a packed rig is set up. Returns null when nothing has to be done
// or nothing can be. `rig` is the blueprint id of the packed rig.
export function readyHands(t, node, rig, { parts = 3.5, avionics = 0.5 } = {}) {
  const here = Object.values(t.assemblies).filter(
    (a) => a.node_id === node && !a.in_transit && a.health > 0.05,
  );
  if (here.some((a) => hands(t, a) * a.health >= WHOLE)) return null;
  const inv = t.inventories[node] || {};
  const worn = here
    .filter((a) => hands(t, a) >= WHOLE)
    .sort((x, y) => y.health - x.health)[0];
  if (
    worn &&
    num(inv, "structural_parts") >= parts &&
    num(inv, "avionics") >= avionics
  )
    return { kind: "repair_assembly", assembly_id: worn.id };
  const kit = Object.values(t.payload_kits || {}).find(
    (k) => k.blueprint_id === rig && k.node_id === node && !k.in_transit,
  );
  return kit
    ? {
        kind: "deploy_kit",
        kit_id: kit.id,
        label: "RX Rig " + node.slice(4) + "-" + t.tick,
      }
    : null;
}
// Material that must stay on a rock because ships are coming and it has neither a pad nor a packed one.
// Returns a Map of node -> stock for the `padStock` option of the budget. The margin covers repairs and
// other small orders that go through in between.
export function padStock(t, pad, { margin = 2.5 } = {}) {
  const need = new Map();
  const stock = {
    structural_parts: pad.fab_parts_t * margin,
    avionics: pad.fab_avionics_t * margin,
  };
  for (const x of Object.values(t.transits || {}))
    if (/^ast_/.test(x.to_node || "") && x.arrive_tick >= t.tick)
      need.set(x.to_node, stock);
  for (const a of Object.values(t.assemblies))
    if (
      !a.in_transit &&
      a.health > 0.4 &&
      num(t.blueprints[a.blueprint_id], "pad_capacity") > 0
    )
      need.delete(a.node_id);
  for (const k of Object.values(t.payload_kits || {}))
    if (!k.in_transit && k.blueprint_id === pad.id) need.delete(k.node_id);
  return need;
}
