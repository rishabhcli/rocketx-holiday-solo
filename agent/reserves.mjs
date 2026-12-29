// Parts and avionics set aside for planned fleets. A delivery meant for ships also looks like free stock to
// the planner that builds storage, and it used to spend the delivery within a few ticks of landing.
const num = (o, k) => Number(o?.[k] || 0);
// Fleets worth reserving for: no more than the cargo fills or the ice can fuel, and none without a window
// inside `ahead` ticks. `each` holds the tonnes one fleet takes: load, ice, parts and avionics.
export function plannedFleets({
  cargo,
  inbound = 0,
  ice,
  windowIn,
  each,
  most = 8,
  ahead = 12000,
}) {
  if (!Number.isFinite(windowIn) || windowIn > ahead) return 0;
  return Math.max(
    0,
    Math.min(
      most,
      Math.floor((cargo + inbound) / each.load),
      Math.floor(ice / each.ice),
    ),
  );
}
// Units of a storage block that may be added now. The fleets' share is taken off first. A store that is
// about to overflow may still use it, because a full store stops every machine on the rock.
export function storageUnits(
  stock,
  { used, total, lack, block, fleets = 0, each, share = 0.8, full = 0.985 },
) {
  const held = used < full * total ? fleets : 0;
  const spare = (kind, perFleet) => {
    const have = num(stock, kind);
    return Math.min(have * share, have - held * perFleet);
  };
  return Math.max(
    0,
    Math.floor(
      Math.min(
        lack / block.cargo_capacity_t,
        spare("structural_parts", each.parts) / block.fab_parts_t,
        spare("avionics", each.avionics) / block.fab_avionics_t,
      ),
    ),
  );
}
