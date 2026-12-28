// Repair queue for worn blocks. The board appraises a block by its health, so restoring health is
// worth the same share of its cost. In the simulator a repair takes half the parts bill for the share it
// restores, up to 25 points per order, and avionics only once health is under 70%.
const APPRAISED = 0.88,
  STEP = 0.25;
const num = (o, k) => Number(o?.[k] || 0);
export function repairCost(blueprint, units, health) {
  const share = Math.min(STEP, Math.max(0, 1 - health));
  return {
    share,
    parts: 0.5 * blueprint.fab_parts_t * units * share * 1.03 + 5,
    avionics: health < 0.7 ? 0.1 * blueprint.fab_avionics_t * units : 0,
  };
}
// Parts a launch rock holds back from repairs. `planned` covers every hull until the end of the race, and
// holding all of it meant no block there was ever repaired. The next few fleets keep their hulls; later
// ones count on the metal and rare earths still lying on the rock, at 80% of what those would make.
export function partsFloor(planned, stock = {}, ground = {}, near = 1.2e5) {
  if (planned <= near) return planned;
  const metals = num(stock, "metals") + 0.9 * num(ground, "metals"),
    rare =
      num(stock, "refined_rare") +
      0.3 * (num(stock, "rare_earths") + 0.9 * num(ground, "rare_earths"));
  const later = Math.min(metals / 1.2, rare / 0.2) * 1.25;
  return Math.max(near, planned - later * 0.8);
}
// `keep` holds stock promised to other orders. The caller turns `out` into one batch.
export function repairQueue(
  t,
  node,
  { keep = {}, minGain = 2e7, limit = 60, skip = new Set() } = {},
) {
  const here = Object.values(t.assemblies).filter(
      (a) => a.node_id === node && !a.in_transit && a.health > 0.05,
    ),
    inv = t.inventories[node] || {};
  let parts = num(inv, "structural_parts") - num(keep, "structural_parts"),
    avionics = num(inv, "avionics") - num(keep, "avionics");
  // An order needs a powered workshop on the same rock. Without one the server refuses it.
  const workshop = here.some(
    (a) =>
      a.policy?.enabled !== false &&
      (a.last_power_ratio ?? 1) > 0.2 &&
      num(t.blueprints[a.blueprint_id], "fab_rate") > 0,
  );
  let lost = 0;
  const list = [];
  for (const a of here) {
    const b = t.blueprints[a.blueprint_id];
    if (!b || a.unit_count < 50 || 1 - a.health < 0.012) continue;
    lost += a.cost_basis * (1 - a.health) * APPRAISED;
    if (skip.has(a.id)) continue;
    const c = repairCost(b, a.unit_count, a.health);
    const gain = a.cost_basis * c.share * APPRAISED;
    if (gain < minGain) continue;
    // Scratches under 5 points wait: the fixed 5 t per order makes them poor value.
    list.push({
      id: a.id,
      ...c,
      gain,
      rank: (gain / c.parts) * Math.min(1, c.share / 0.05),
    });
  }
  list.sort((x, y) => y.rank - x.rank);
  const out = [];
  let gain = 0;
  if (workshop)
    for (const r of list) {
      if (out.length >= limit) break;
      if (r.parts > parts || r.avionics > Math.max(0, avionics)) continue;
      parts -= r.parts;
      avionics -= r.avionics;
      gain += r.gain;
      out.push({ kind: "repair_assembly", assembly_id: r.id });
    }
  return {
    out,
    workshop,
    lost,
    gain,
    partsLeft: parts,
    avionicsLeft: avionics,
  };
}
