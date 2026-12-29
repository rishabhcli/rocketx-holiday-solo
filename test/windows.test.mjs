import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { HOURS_PER_TICK, lambert, state } from "../agent/lambert.mjs";
import { outlook, pickWindows, solve } from "../agent/windows.mjs";
const { earth, flown } = JSON.parse(
  readFileSync(new URL("../examples/transfers.json", import.meta.url)),
);

test("the fast solver agrees with the reference solver to a millimetre a second", () => {
  let n = 0;
  for (const { target } of flown)
    for (let dep = 100000; dep < 104000; dep += 370)
      for (const tof of [480, 900, 1500, 2400]) {
        const r1 = state(target, dep)[0],
          r2 = state(earth, dep + tof)[0],
          dt = tof * HOURS_PER_TICK * 3600;
        const fast = solve(r1, r2, dt),
          slow = lambert(r1, r2, dt);
        if (!fast || !slow) continue;
        n++;
        slow.flat().forEach((x, i) => assert.ok(Math.abs(x - fast[i]) < 1e-6));
      }
  assert.ok(n > 40, "compared " + n);
});

test("no arc comes back as null, never as a bad number", () => {
  assert.equal(solve([1.5e8, 0, 0], [3e8, 0, 0], 1e7), null);
  assert.equal(solve([1.5e8, 0, 0], [0, 1.5e8, 0], 1), null);
});

test("the outlook keeps to the arrival speed cap", () => {
  const rows = outlook(earth, flown[0].target, 119000, {
    span: 1200,
    maxArrival: 6,
  });
  assert.equal(rows.length, 21);
  const good = rows.filter((r) => Number.isFinite(r.burn));
  assert.ok(good.length > 0);
  for (const r of good) {
    assert.ok(r.arrive <= 6 && r.burn > 0);
    assert.ok(r.tof >= 480 && r.tof <= 3600);
  }
});

test("waiting ships get enough departures, and a small saving is not worth a long wait", () => {
  const row = (depart, burn) => ({ depart, burn, tof: 900, arrive: 4 });
  const rows = [
    row(0, 3.5),
    row(60, 2.0),
    row(120, 2.01),
    row(180, 3.4),
    row(240, 2.02),
  ];
  const one = pickWindows(rows, 0, 1, 0);
  assert.deepEqual(
    one.windows.map((w) => [w.from, w.to, w.best.burn]),
    [
      [60, 120, 2.0],
      [240, 240, 2.02],
    ],
  );
  assert.equal(pickWindows(rows, 0, 5, 0).windows.length, 1);
  const slow = pickWindows([row(0, 2.1), row(3600, 2.09)], 0, 1, 1e-4);
  assert.deepEqual(
    slow.windows.map((w) => w.from),
    [0],
  );
  assert.deepEqual(pickWindows([row(0, Infinity)], 0, 1), {
    limit: 0,
    windows: [],
  });
});

test("a departure has to stay under the arrival cap when its order is late", () => {
  const body = flown[0].target;
  const arrival = (depart, tof) => {
    const [r2, v2] = state(earth, depart + tof);
    const l = solve(state(body, depart)[0], r2, tof * HOURS_PER_TICK * 3600);
    return Math.hypot(l[3] - v2[0], l[4] - v2[1], l[5] - v2[2]);
  };
  const tooFast = (late, maxArrival) =>
    outlook(earth, body, 119000, { span: 1200, maxArrival, late }).filter(
      (r) =>
        Number.isFinite(r.burn) &&
        [1, 2].some((k) => arrival(r.depart + k, r.tof) > maxArrival),
    ).length;
  // caps set just above a real arrival, so that a late order goes over them
  let risky = 0;
  for (const r of outlook(earth, body, 119000, { span: 1200, late: 0 })) {
    if (!Number.isFinite(r.burn)) continue;
    const cap = r.arrive + 1e-6;
    risky += tooFast(0, cap);
    assert.equal(tooFast(2, cap), 0);
  }
  assert.ok(risky > 0);
});
