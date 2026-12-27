// Storage doors. A switched-on block wears even when all it does is offer storage, and a closed one does
// not. Stock above the open storage never disappears, so blocks only need to be open while something on
// the rock is digging, refining or building.

// Drills rest before the store is full: at 80% of a small store, 1 Mt below a middling one, 95% of a large
// one. These two convert between open capacity and the stock a drill will fill it to.
export const fillLine = (cap) =>
  cap - Math.max(0.05 * cap, Math.min(0.2 * cap, 1e6));
export const capacityFor = (stock) =>
  stock <= 4e6 ? stock / 0.8 : stock <= 19e6 ? stock + 1e6 : stock / 0.95;
// Open capacity the rock needs for the next `ahead` ticks. `rate` is tonnes dug per tick.
export function roomNeeded({
  used,
  total,
  rate = 0,
  active = false,
  ahead = 14,
}) {
  let need = active && used < total * 0.999 ? used * 1.012 + 3e4 : 0;
  const room = fillLine(total) - used;
  if (rate > 0 && room > Math.max(3 * rate, 5e3, 0.004 * total))
    need = Math.max(
      need,
      capacityFor(used + Math.min(room, ahead * rate) + 1e3),
    );
  return Math.min(need, total);
}
// blocks: [{ id, cap, value, open, workshop }]. Opens the least value per tonne of room, prefers blocks
// that are open already, then closes any the rest can cover for.
export function choose(blocks, need, base = 0) {
  const wear = (b) => b.value * (b.workshop ? 4 : 1) * (b.open ? 0.8 : 1);
  const picked = [];
  let have = base;
  for (const b of blocks
    .filter((b) => b.cap > 0)
    .sort((x, y) => wear(x) / x.cap - wear(y) / y.cap)) {
    if (have >= need) break;
    picked.push(b);
    have += b.cap;
  }
  const keep = new Set(picked.map((b) => b.id));
  for (const b of picked.slice().sort((x, y) => wear(y) - wear(x)))
    if (have - b.cap >= need) {
      have -= b.cap;
      keep.delete(b.id);
    }
  return {
    open: blocks.filter((b) => keep.has(b.id) && !b.open).map((b) => b.id),
    close: blocks.filter((b) => !keep.has(b.id) && b.open).map((b) => b.id),
    have,
  };
}
