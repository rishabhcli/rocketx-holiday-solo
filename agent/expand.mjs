// Picks the next colony targets once the home asteroids are mined out.
// Each launch is one packed C2 seed kit, a carrier and three tankers from an equatorial pad.
// With 22.6 t aboard, the carrier has flown 5.95 km/s total; the default cap keeps ~0.4 km/s spare.
import { earliestArrival } from "./lambert.mjs";
export function targets(asteroids, earth, now, { cap = 5.5, minReserves = 300000, skip = [], horizon = 1500 } = {}) {
  const out = [];
  for (const a of asteroids) {
    if (!a.capturable || skip.includes(a.id) || (a.remaining_reserves_t || 0) < minReserves) continue;
    const best = earliestArrival(earth, a.orbital_elements, now, cap, { horizon });
    if (best) out.push({ id: a.id, type: a.spectral_class, reserves: a.remaining_reserves_t, ...best });
  }
  return out.sort((x, y) => x.arrive - y.arrive);
}
// Cash-limited schedule: biggest bodies first, launches six ticks before departure, at most
// one launch group per tick (the pad allows four rocket launches per tick).
export function schedule(list, cash, { costPerLaunch = 2.45e6, reserve = 1.5e6 } = {}) {
  const picked = [];
  let left = cash - reserve;
  for (const t of [...list].sort((a, b) => b.reserves - a.reserves)) {
    if (left < costPerLaunch) break;
    if (picked.some((p) => Math.abs(p.depart - t.depart) < 2)) continue;
    picked.push({ ...t, launchTick: t.depart - 6 });
    left -= costPerLaunch;
  }
  return picked.sort((a, b) => a.launchTick - b.launchTick);
}
