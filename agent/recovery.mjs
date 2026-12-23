// Fault recovery for a fleet of RX Seed assemblies.
// 1. Bind every seed to the fault-clearing program (flight/seed_fix_v1.py). It stays disabled
//    while a seed is healthy and only runs bakeout, purge or dust sweeps while a fault is open.
// 2. Pay for repairs with the colony's own hardware: scrap the healthiest seeds, turn the metal
//    into structural parts and repair everything that is left.
// Yields measured in the simulator: scrap returns 0.45 t metals and 0.30 t parts per tonne of
// dry mass at full health, fabricate_parts turns 1.4 t metals into 1.25 t parts, and a full
// repair costs 0.376 t of parts per tonne of dry mass (0.094 per 25-point step).
export const SCRAP_METALS = 0.45,
  SCRAP_PARTS = 0.3,
  PARTS_PER_METAL = 1.25 / 1.4,
  REPAIR_PARTS = 0.376;
const seeds = (t, node) =>
  Object.values(t.assemblies).filter(
    (a) => a.node_id === node && !a.in_transit && /^RX Seed/.test(a.label || ""),
  );
const id = (a) => a.assembly_id || a.id;
export function rebind(t, program) {
  return Object.values(t.assemblies)
    .filter((a) => /^RX Seed/.test(a.label || "") && a.site_autonomy_program_id !== program)
    .map((a) => ({ kind: "bind_site_autonomy", assembly_id: id(a), program_id: program }));
}
export function faultCount(t) {
  return Object.values(t.assemblies).filter((a) => a.active_fault).length;
}
// dryMass: blueprint id -> dry tonnes per unit.
export function repairPlan(t, node, dryMass) {
  const list = seeds(t, node).map((a) => ({
    id: id(a),
    units: a.unit_count,
    health: +a.health,
    dry: (dryMass[a.blueprint_id] || 0) * a.unit_count,
  }));
  const inv = t.inventories[node] || {};
  let parts = (inv.structural_parts || 0) + PARTS_PER_METAL * (inv.metals || 0);
  let need = list.reduce((s, x) => s + REPAIR_PARTS * x.dry * (1 - x.health), 0);
  const order = [...list].sort((a, b) => b.health - a.health);
  let k = 0;
  while (k < order.length && parts < need) {
    const x = order[k++];
    parts += (SCRAP_PARTS + PARTS_PER_METAL * SCRAP_METALS) * x.dry * x.health;
    need -= REPAIR_PARTS * x.dry * (1 - x.health);
  }
  return {
    scrap: order.slice(0, k).map((x) => x.id),
    repair: order.slice(k).filter((x) => x.health < 0.999).map((x) => x.id),
    partsAfterScrap: parts,
    partsNeeded: Math.max(0, need),
  };
}
