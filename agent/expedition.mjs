// The caller supplies one telemetry snapshot and reserves any approved batch locally.
export function growthLimit({ active, current, maximum, stock, recipe, keep = {} }) {
  if (![active, current, maximum].every(Number.isSafeInteger) || active < 1 || current < 0) return 0;
  // Rounding 98% of the only fabricator down to zero would strand the first seed.
  let capacity = Math.min(maximum - current, Math.max(1, Math.floor(0.98 * active)));
  const entries = Object.entries(recipe);
  if (!entries.length) return 0;
  for (const [item, perUnit] of entries) {
    const available = stock[item] ?? 0;
    const reserve = keep[item] ?? 0;
    if (![available, reserve, perUnit].every(Number.isFinite) || perUnit <= 0 || reserve < 0) return 0;
    capacity = Math.min(capacity, Math.floor((available - reserve) / perUnit));
  }
  return Math.max(0, capacity);
}

export function departureHold({ tick, first, last, attempts, limit, phase, busy, workers, minimum, settled }) {
  if (['fly', 'down', 'lost?', 'lost'].includes(phase)) return phase;
  if (settled) return 'occupied';
  if (![tick, first, last, attempts, limit, workers, minimum].every(Number.isSafeInteger)) return 'invalid';
  if (tick < first) return 'early';
  if (tick > last) return 'expired';
  if (attempts >= limit) return 'attempt limit';
  if (busy) return 'busy';
  if (workers < minimum) return 'starting';
  return null;
}
