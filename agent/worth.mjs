// What a rock is still worth: best appraised value of units that can be built from its remaining reserves under a slot allowance (small linear program over recipes and modules).
const F = 0.88;
export const MOD = {
  mass_driver: [3.2, 0.75, 0.65, 64],
  solar_array: [0.7, 0.12, 0, 15],
  shipyard_core: [3.6, 0.9, 0, 52],
};
export function lp(c, Am, b) {
  const m = b.length,
    n = c.length;
  const T = Am.map((r, i) => [
    ...r,
    ...Array.from({ length: m }, (_, j) => +(i === j)),
    b[i],
  ]);
  T.push([...c.map((x) => -x), ...Array(m).fill(0), 0]);
  const B = Array.from({ length: m }, (_, i) => n + i);
  for (let it = 0; it < 400; it++) {
    let q = -1,
      mn = -1e-9;
    for (let j = 0; j < n + m; j++)
      if (T[m][j] < mn) {
        mn = T[m][j];
        q = j;
      }
    if (q < 0) break;
    let p = -1,
      r = Infinity;
    for (let i = 0; i < m; i++)
      if (T[i][q] > 1e-12) {
        const v = T[i][n + m] / T[i][q];
        if (v < r - 1e-12) {
          r = v;
          p = i;
        }
      }
    if (p < 0) return { v: 0, x: Array(n).fill(0) };
    const pv = T[p][q];
    T[p] = T[p].map((x) => x / pv);
    for (let i = 0; i <= m; i++)
      if (i !== p && Math.abs(T[i][q]) > 1e-15) {
        const f = T[i][q];
        const R = T[i],
          Q = T[p];
        for (let j = 0; j <= n + m; j++) R[j] -= f * Q[j];
      }
    B[p] = q;
  }
  const x = Array(n).fill(0);
  B.forEach((j, i) => {
    if (j < n) x[j] = T[i][n + m];
  });
  return { v: T[m][n + m], x };
}
export function worth(r, slotsPerMt = 0.5) {
  const k = 1e-3;
  const M = (r.metals || 0) * k,
    G = (r.regolith || 0) * k,
    E = (r.rare_earths || 0) * k,
    Pg = (r.pgms || 0) * k,
    Si = (r.silicon || 0) * k;
  const mt = Object.values(r).reduce((a, b) => a + b, 0) / 1e6;
  const ms = Object.keys(MOD);
  const names = [
    "smelt",
    "refine",
    "parts",
    "avio",
    "alloy",
    "carb",
    "frame",
    ...ms,
  ];
  const rows = [],
    b = [];
  const row = (o, x) => {
    rows.push(names.map((n) => o[n] || 0));
    b.push(x);
  };
  const each = (i) => Object.fromEntries(ms.map((m) => [m, MOD[m][i]]));
  row(
    {
      smelt: -1.1,
      refine: -0.3,
      parts: 1.4,
      avio: 0.3,
      alloy: 1.2,
      carb: -1.15,
    },
    M,
  );
  row({ smelt: -0.55, parts: 0.3, avio: 0.8 }, Si);
  row({ refine: -0.48, avio: 0.35, alloy: 0.2, ...each(2) }, 0);
  row({ parts: -1.25, alloy: -1.25, frame: 2.6, ...each(0) }, 0);
  row({ avio: -0.65, alloy: -0.18, frame: 0.25, ...each(1) }, 0);
  row({ alloy: 0.15, carb: -0.28 }, Pg);
  row({ smelt: 3.2, carb: 2.4 }, G);
  row({ refine: 1.6, carb: 0.6 }, E);
  row({ frame: -12, ...Object.fromEntries(ms.map((m) => [m, 1])) }, 0);
  row({ frame: 1 }, slotsPerMt * mt * 1e4 * k);
  if (Pg < 1) row({ carb: 1 }, 0);
  const s = lp(
    names.map((n) =>
      n === "frame" ? 18e3 * F : MOD[n] ? MOD[n][3] * 1e3 * F : 0,
    ),
    rows,
    b,
  );
  return {
    v: s.v / k,
    x: Object.fromEntries(names.map((n, i) => [n, s.x[i] / k])),
  };
}
