// Heat on a rock. Every block there shares one grid, and a block with no power cools until its batteries
// crack at 218 K. Finished blocks draw a little heat for the rest of the race, so some panels have to stay
// even after the machines that carried them have nothing left to do.
const finished = (b) => /^RX (Value|Hold)/.test(b?.name || "");
const machine = (b) =>
  !!b &&
  !finished(b) &&
  !/Pad|Silo|Haul|Ret|Tug/.test(b.name || "") &&
  (b.fab_rate > 0 || b.process_rate > 0 || b.extraction_rate_t > 0);
// kW per unit that holds a parked block near 247 K at `au` from the Sun, fitted to battery readings.
export const heatNeed = (au) =>
  Math.max(0, 0.083 * (248 - 390 / Math.sqrt(au))) + 0.15;
// Panels wear with the block they sit on, and dust takes up to half of what is left.
const solar = (a, b) =>
  (b.power_gen_solar_kw || 0) *
  a.unit_count *
  Math.min(1, a.health) *
  (1 - Math.min(0.5, a.hardware?.solar_dust_coat || 0));
export function heatBudget(t, node) {
  const rock = t.discovered_asteroids?.[node];
  if (!rock) return null;
  const el = rock.orbital_elements || {},
    now = rock.state_vector?.helio_r_au || 3,
    far = Math.max(now, (el.a || now) * (1 + (el.e || 0)));
  const out = { now, far, need: 0, needFar: 0, supply: 0, supplyFar: 0 };
  for (const a of Object.values(t.assemblies)) {
    if (a.node_id !== node || a.in_transit || !(a.health > 0.05)) continue;
    const b = t.blueprints[a.blueprint_id];
    if (!finished(b) && !machine(b)) continue;
    const nuclear =
      (b.power_gen_nuclear_kw || 0) * a.unit_count * Math.min(1, a.health);
    out.supply += solar(a, b) / now ** 2 + nuclear;
    out.supplyFar += solar(a, b) / far ** 2 + nuclear;
    if (finished(b)) {
      out.need += a.unit_count * heatNeed(now);
      out.needFar += a.unit_count * heatNeed(far);
    }
  }
  return out;
}
// Would recycling this assembly leave the finished blocks around it short of heat? The budget asks this
// before it lets a scrap order through.
export function keepsWarm(t, a) {
  const b = t.blueprints[a.blueprint_id],
    h = heatBudget(t, a.node_id);
  if (!h || !b || !(a.health > 0.05) || (!finished(b) && !machine(b)))
    return false;
  const gives = solar(a, b) / h.now ** 2,
    takes = finished(b) ? a.unit_count * heatNeed(h.now) : 0;
  if (gives <= takes || gives < 0.004 * h.need) return false;
  const others = Object.values(t.assemblies).some(
    (x) =>
      x.id !== a.id &&
      x.node_id === a.node_id &&
      !x.in_transit &&
      x.health > 0.05 &&
      finished(t.blueprints[x.blueprint_id]),
  );
  return others && h.supply - gives < (h.need - takes) * 1.12;
}
// Units of a solar block to add so the rock stays warm at the far end of its orbit.
export function panelsNeeded(t, node, blueprint) {
  const h = heatBudget(t, node);
  if (!h) return 0;
  const lack = h.needFar * 1.12 - h.supplyFar,
    each =
      ((blueprint.power_gen_solar_kw || 0) / h.far ** 2) * 0.9 -
      heatNeed(h.far);
  return lack > 0 && each > 5 ? Math.ceil(lack / each) + 20 : 0;
}
