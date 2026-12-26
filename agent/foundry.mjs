// Plan the finishing pass for a simulator colony. These functions do not read the live game.
import { lp } from "./worth.mjs";

const num = (o, k) => Number(o?.[k] || 0);

export const RCP = {
  smelt: "smelt_regolith",
  refine: "refine_rare_earths",
  carb: "carbonyl_pgm_refining",
  parts: "fabricate_parts",
  avio: "fabricate_avionics",
  alloy: "alloy_niobium_nozzles",
};
export function best(res, inv, ds, lam, o = {}) {
  const k = 1e-3,
    y = o.yield || 0.96;
  const g = (c) => num(res, c) * y * k + num(inv, c) * k;
  const names = [
    "smelt",
    "refine",
    "carb",
    "parts",
    "avio",
    "alloy",
    "stoP",
    "stoT",
    "stoR",
    ...ds.map((d) => d.code),
  ];
  const rows = [],
    b = [];
  const row = (c, x) => {
    rows.push(names.map((n) => c[n] || 0));
    b.push(Math.max(0, x));
  };
  const each = (q) => Object.fromEntries(ds.map((d) => [d.code, d[q]]));
  row(
    {
      smelt: -1.1,
      refine: -0.3,
      carb: -1.15,
      parts: 1.4,
      avio: 0.3,
      alloy: 1.2,
    },
    g("metals"),
  );
  row({ smelt: -0.55, parts: 0.3, avio: 0.8 }, g("silicon"));
  row(
    { refine: -0.48, avio: 0.35, alloy: 0.2, stoR: 1, ...each("r") },
    num(inv, "refined_rare") * k,
  );
  row(
    { parts: -1.25, alloy: -1.25, ...each("p") },
    num(inv, "structural_parts") * k,
  );
  row({ avio: -0.65, alloy: -0.18, ...each("a") }, num(inv, "avionics") * k);
  row({ alloy: 0.15, carb: -0.28, stoP: 1 }, g("pgms"));
  row({ smelt: 3.2, carb: 2.4 }, g("regolith"));
  row({ refine: 1.6, carb: 0.6 }, g("rare_earths"));
  row({ stoT: 1 }, g("thorium_isotopes"));
  row(
    {
      stoP: 1,
      stoT: 1,
      stoR: 1,
      ...Object.fromEntries(
        ds
          .filter((d) => /^[HYM]/.test(d.code))
          .map((d) => [d.code, -0.96 * (d.cargo || 0)]),
      ),
    },
    Math.max(0, o.room || 0) * k,
  );
  if (!o.metallic) row({ carb: 1 }, 0);
  const s = lp(
    names.map((n) =>
      n === "stoP"
        ? o.vP || 2600
        : n === "stoT"
          ? o.vT || 2300
          : n === "stoR"
            ? o.vR || 1300
            : RCP[n]
              ? -1
              : ds.find((d) => d.code === n).v - lam,
    ),
    rows,
    b,
  );
  const x = Object.fromEntries(names.map((n, i) => [n, s.x[i] / k]));
  return x;
}

// split a list of machine blocks between jobs in the wanted proportions, keeping current jobs where possible
export function assign(blocks, want, cur, acc) {
  const tot = blocks.reduce((q, a) => q + a.w, 0),
    sum = Object.values(want).reduce((q, x) => q + x, 0);
  const out = {};
  if (!tot || !(sum > 0)) return out;
  const goal = Object.fromEntries(
    Object.entries(want)
      .filter(([, x]) => x / sum > 0.004)
      .map(([k, x]) => [k, (x / sum) * tot]),
  );
  const have = Object.fromEntries(Object.keys(goal).map((k) => [k, 0]));
  const owe = (k) =>
    goal[k] -
    have[k] +
    0.35 * Math.max(-3 * tot, Math.min(3 * tot, acc?.[k] || 0));
  for (const a of blocks.slice().sort((x, y) => y.w - x.w)) {
    let b = null,
      m = -Infinity;
    for (const k of Object.keys(goal)) {
      const d = owe(k);
      if (d > m) {
        m = d;
        b = k;
      }
    }
    const c = cur(a);
    if (goal[c] !== undefined && owe(c) > m - 0.45 * a.w) b = c;
    have[b] += a.w;
    out[a.id] = b;
  }
  if (acc) {
    for (const k of Object.keys(acc)) if (goal[k] === undefined) delete acc[k];
    for (const k of Object.keys(goal))
      acc[k] = Math.max(
        -4 * tot,
        Math.min(4 * tot, (acc[k] || 0) + goal[k] - have[k]),
      );
  }
  return out;
}
// drills always serve whichever ore has the fewest ticks of supply on hand
export function dig(blocks, dem, stock, yieldOf, cur, top = 16) {
  const plus = {},
    out = {};
  const ores = Object.keys(dem).filter((o) => dem[o] > 0.01);
  for (const b of blocks.slice().sort((x, y) => y.w - x.w)) {
    let best = null,
      m = Infinity;
    for (const o of ores) {
      const cv = ((stock[o] || 0) + (plus[o] || 0) * 6) / dem[o];
      const adj = cv * (cur(b) === o ? 0.85 : 1);
      if (adj < m) {
        m = adj;
        best = o;
      }
    }
    if (!best) break;
    if (m > top) best = null;
    if (best) {
      plus[best] = (plus[best] || 0) + b.w * 2.4 * yieldOf(best);
      out[b.id] = best;
    }
  }
  return out;
}
