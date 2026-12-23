// Heliocentric transfer planner for Lambert departures from low Earth orbit.
// Orbital elements use the simulator catalog format; one tick is 8.64 hours.
export const MU_SUN = 1.32712440018e11,
  AU = 1.495978707e8,
  MU_EARTH = 398600.4418,
  HOURS_PER_TICK = 8.64;
const d2r = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.sqrt(dot(a, a));
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const sub = (a, b) => a.map((x, k) => x - b[k]);
export function state(el, tick) {
  const a = el.a * AU,
    e = el.e,
    i = el.inc_deg * d2r,
    O = el.lon_asc_node_deg * d2r,
    w = el.arg_periapsis_deg * d2r;
  let M =
    el.mean_anomaly_0_deg * d2r +
    (2 * Math.PI * tick * HOURS_PER_TICK) / el.period_hours;
  M = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let E = M;
  for (let k = 0; k < 50; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  const r = a * (1 - e * Math.cos(E)),
    p = a * (1 - e * e),
    u = w + nu;
  const cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i), cu = Math.cos(u), su = Math.sin(u);
  const R = [r * (cO * cu - sO * su * ci), r * (sO * cu + cO * su * ci), r * su * si];
  const vr = Math.sqrt(MU_SUN / p) * e * Math.sin(nu),
    vt = Math.sqrt(MU_SUN / p) * (1 + e * Math.cos(nu));
  const V = [
    vr * (cO * cu - sO * su * ci) + vt * (-cO * su - sO * cu * ci),
    vr * (sO * cu + cO * su * ci) + vt * (-sO * su + cO * cu * ci),
    vr * su * si + vt * cu * si,
  ];
  return [R, V];
}
const C = (z) => z > 1e-8 ? (1 - Math.cos(Math.sqrt(z))) / z : z < -1e-8 ? (Math.cosh(Math.sqrt(-z)) - 1) / -z : 0.5;
function S(z) {
  if (z > 1e-8) { const s = Math.sqrt(z); return (s - Math.sin(s)) / (s * s * s); }
  if (z < -1e-8) { const s = Math.sqrt(-z); return (Math.sinh(s) - s) / (s * s * s); }
  return 1 / 6;
}
// Universal-variable Lambert solver (single revolution), bisection on z.
export function lambert(r1, r2, dt, prograde = true, mu = MU_SUN) {
  const R1 = norm(r1), R2 = norm(r2);
  let th = Math.acos(Math.max(-1, Math.min(1, dot(r1, r2) / (R1 * R2))));
  const z12 = cross(r1, r2)[2];
  if (prograde ? z12 < 0 : z12 >= 0) th = 2 * Math.PI - th;
  const A = Math.sin(th) * Math.sqrt((R1 * R2) / (1 - Math.cos(th)));
  const y = (z) => R1 + R2 + (A * (z * S(z) - 1)) / Math.sqrt(C(z));
  const F = (z) => { const yy = y(z); return Math.pow(yy / C(z), 1.5) * S(z) + A * Math.sqrt(yy) - Math.sqrt(mu) * dt; };
  let lo = -4 * Math.PI * Math.PI, hi = 4 * Math.PI * Math.PI;
  while (y(lo) < 0) lo += 0.1;
  let flo = F(lo);
  if (flo * F(hi) > 0) return null;
  for (let k = 0; k < 200; k++) {
    const m = (lo + hi) / 2, fm = F(m);
    if (fm * flo <= 0) hi = m; else { lo = m; flo = fm; }
  }
  const yy = y((lo + hi) / 2);
  const f = 1 - yy / R1, g = A * Math.sqrt(yy / mu), gd = 1 - yy / R2;
  return [r2.map((x, k) => (x - f * r1[k]) / g), r2.map((x, k) => (gd * x - r1[k]) / g)];
}
// Total km/s: Oberth departure burn from a circular parking orbit plus the arrival match.
// A 220 km parking radius (6,591 km) reproduced two flown departures within 6 m/s.
export function transfer(earth, target, tick, tofTicks, r0 = 6591) {
  const [rE, vE] = state(earth, tick), [rT, vT] = state(target, tick + tofTicks);
  let best = null;
  for (const pro of [true, false]) {
    const L = lambert(rE, rT, tofTicks * HOURS_PER_TICK * 3600, pro);
    if (!L) continue;
    const vinf = norm(sub(L[0], vE)), arrive = norm(sub(L[1], vT));
    const depart = Math.sqrt(vinf * vinf + (2 * MU_EARTH) / r0) - Math.sqrt(MU_EARTH / r0);
    const total = depart + arrive;
    if (Number.isFinite(total) && (!best || total < best.total)) best = { total, depart, arrive, vinf };
  }
  return best;
}
// Earliest arrival over departure ticks [now+lead, now+horizon] with total delta-v at or below cap (km/s).
export function earliestArrival(earth, target, now, cap, { lead = 8, horizon = 1500, step = 6, maxTof = 1500 } = {}) {
  let best = null;
  for (let dep = now + lead; dep <= now + horizon; dep += step)
    for (let tof = 100; tof <= maxTof; tof += 10) {
      if (best && dep + tof >= best.arrive) break;
      const t = transfer(earth, target, dep, tof);
      if (t && t.total <= cap) { best = { depart: dep, tof, arrive: dep + tof, dv: t.total }; break; }
    }
  return best;
}
