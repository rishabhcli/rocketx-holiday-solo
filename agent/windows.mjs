// Launch windows to Earth. A fast prograde Lambert solve scans thousands of departure and flight-time
// pairs; lambert.mjs stays the reference for the burn that is flown. Orbits use the simulator's
// catalog format, times are in ticks, speeds in km/s.
import { HOURS_PER_TICK, MU_SUN, state } from "./lambert.mjs";
const TICK_S = HOURS_PER_TICK * 3600,
  PI2 = 4 * Math.PI * Math.PI,
  ROOT_MU = Math.sqrt(MU_SUN);
const cs = [0, 0];
// Stumpff functions, written into one shared pair so the inner loop allocates nothing.
function stumpff(z) {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    cs[0] = (1 - Math.cos(s)) / z;
    cs[1] = (s - Math.sin(s)) / (s * z);
  } else if (z < -1e-6) {
    const s = Math.sqrt(-z);
    cs[0] = (Math.cosh(s) - 1) / -z;
    cs[1] = (Math.sinh(s) - s) / (s * -z);
  } else {
    cs[0] = 0.5;
    cs[1] = 1 / 6;
  }
}
// Returns [v1x, v1y, v1z, v2x, v2y, v2z], or null when there is no single-revolution arc.
export function solve(r1, r2, dt) {
  const R1 = Math.hypot(...r1),
    R2 = Math.hypot(...r2);
  const c = (r1[0] * r2[0] + r1[1] * r2[1] + r1[2] * r2[2]) / (R1 * R2);
  let th = Math.acos(Math.max(-1, Math.min(1, c)));
  if (r1[0] * r2[1] - r1[1] * r2[0] < 0) th = 2 * Math.PI - th;
  const A = Math.sin(th) * Math.sqrt((R1 * R2) / (1 - Math.cos(th)));
  if (!Number.isFinite(A) || Math.abs(A) < 1) return null;
  const F = (z) => {
    stumpff(z);
    const y = R1 + R2 + (A * (z * cs[1] - 1)) / Math.sqrt(cs[0]);
    if (y < 0) return NaN;
    const q = y / cs[0];
    return q * Math.sqrt(q) * cs[1] + A * Math.sqrt(y) - ROOT_MU * dt;
  };
  let lo = -PI2,
    hi = PI2 * 0.99999,
    f = F(lo);
  for (let k = 0; Number.isNaN(f) && k < 200; k++) f = F((lo += 0.4));
  if (!(f < 0) || !(F(hi) > 0)) return null;
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2;
    if (F(m) < 0) lo = m;
    else hi = m;
  }
  stumpff((lo + hi) / 2);
  const z = (lo + hi) / 2;
  const y = R1 + R2 + (A * (z * cs[1] - 1)) / Math.sqrt(cs[0]);
  const ff = 1 - y / R1,
    g = A * Math.sqrt(y / MU_SUN),
    gd = 1 - y / R2;
  return [
    (r2[0] - ff * r1[0]) / g,
    (r2[1] - ff * r1[1]) / g,
    (r2[2] - ff * r1[2]) / g,
    (gd * r2[0] - r1[0]) / g,
    (gd * r2[1] - r1[1]) / g,
    (gd * r2[2] - r1[2]) / g,
  ];
}
const gap = (l, k, v) =>
  Math.hypot(l[k] - v[0], l[k + 1] - v[1], l[k + 2] - v[2]);

// Cheapest burn home for every departure in the span. Leaving a small body costs almost nothing, so the
// burn is the difference between the transfer orbit and the body's own velocity.
// An order can arrive a tick or two late while its flight time stays as ordered, and on some routes that
// adds a lot of arrival speed. A departure only counts if it stays under the cap for `late` more ticks.
export function outlook(
  earth,
  body,
  tick,
  {
    span = 3600,
    step = 60,
    minTof = 480,
    maxTof = 3600,
    tofStep = 120,
    maxArrival = 13.2,
    late = 2,
  } = {},
) {
  const seen = new Map(),
    rows = [];
  const at = (k) => {
    let e = seen.get(k);
    if (!e) seen.set(k, (e = state(earth, k)));
    return e;
  };
  const arrival = (k, tof) => {
    const [r2, v2] = at(k + tof),
      l = solve(state(body, k)[0], r2, tof * TICK_S);
    return l ? gap(l, 3, v2) : Infinity;
  };
  const holds = (k, tof) => {
    for (let i = 1; i <= late; i++)
      if (arrival(k + i, tof) > maxArrival) return false;
    return true;
  };
  for (let d = 0; d <= span; d += step) {
    const [r1, v1] = state(body, tick + d);
    let best = null;
    for (let tof = minTof; tof <= maxTof; tof += tofStep) {
      const [r2, v2] = at(tick + d + tof);
      const l = solve(r1, r2, tof * TICK_S);
      if (!l) continue;
      const arrive = gap(l, 3, v2);
      if (arrive > maxArrival) continue;
      const burn = gap(l, 0, v1);
      if ((!best || burn < best.burn) && holds(tick + d, tof))
        best = { depart: tick + d, tof, burn, arrive };
    }
    rows.push(best || { depart: tick + d, tof: 0, burn: Infinity, arrive: 0 });
  }
  return rows;
}

// Which of those departures to use. A later window has to be cheaper to be worth the wait, by `perTick`
// km/s for each tick. `needed` is how many departure slots the waiting ships will take up.
export function pickWindows(rows, tick, needed, perTick = 6e-6) {
  const cost = (r) => r.burn + perTick * (r.depart - tick);
  const good = rows
    .filter((r) => Number.isFinite(r.burn))
    .sort((a, b) => cost(a) - cost(b));
  if (!good.length) return { limit: 0, windows: [] };
  const k = Math.min(good.length, Math.max(1, Math.ceil(needed))) - 1;
  const limit = Math.max(cost(good[0]) + 0.03, cost(good[k]));
  const windows = [];
  let w = null;
  for (const r of rows) {
    if (Number.isFinite(r.burn) && cost(r) <= limit + 1e-9) {
      if (!w) windows.push((w = { from: r.depart, to: r.depart, best: r }));
      w.to = r.depart;
      if (r.burn < w.best.burn) w.best = r;
    } else w = null;
  }
  return { limit, windows };
}
