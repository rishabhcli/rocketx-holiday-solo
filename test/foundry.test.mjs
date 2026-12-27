import assert from "node:assert/strict";
import test from "node:test";
import { budget, inventory } from "../agent/budget.mjs";
import { affordable, best, assign, dig } from "../agent/foundry.mjs";
import { shipFuel, dvOf, loadPer } from "../agent/freight.mjs";
import { lp, worth } from "../agent/worth.mjs";

const node = "demo-rock";
const bp = "demo-builder";
const expand = (assembly_id, add_units) => ({
  kind: "expand_facility",
  assembly_id,
  add_units,
  use_local_fabrication: true,
});
const open = (label) => ({
  kind: "build_assembly",
  label,
  node_id: node,
  blueprint_id: bp,
  use_local_fabrication: true,
});
function telemetry(tick = 20, built = 9) {
  return {
    tick,
    assemblies: {
      a: {
        id: "a",
        label: "builder-a",
        node_id: node,
        blueprint_id: bp,
        unit_count: built,
      },
    },
    blueprints: {
      [bp]: {
        name: "Builder",
        fab_parts_t: 2,
        fab_avionics_t: 1,
        import_cost: 100,
      },
    },
    inventories: { [node]: { structural_parts: 10, avionics: 5 } },
  };
}

test("the same parts cannot pay for two foundry orders", () => {
  const t = telemetry();
  const orders = [open("demo-new"), expand("demo-new", 3), expand("a", 7)];
  const r = budget(t, orders, inventory(t));
  assert.deepEqual(r.out, [orders[0], orders[1], expand("a", 1)]);
  assert.equal(
    r.state.alloc.reduce((sum, a) => sum + a.q, 0),
    5,
  );
  assert.equal(t.inventories[node].structural_parts, 10);
});

test("the next tick reserves only orders that have not settled", () => {
  const t = telemetry();
  const planned = budget(t, [expand("a", 2), open("demo-new")], inventory(t));
  const next = telemetry(21, 11);
  next.inventories[node] = { structural_parts: 6, avionics: 3 };
  const hold = inventory(next, planned.state);
  assert.equal(hold.wait, 1);
  assert.equal(hold.prior, 1);
  assert.equal(hold.base[node].structural_parts, 4);
  assert.ok(hold.pending.has("demo-new"));
});

test("an order clipped by the send cap is not reserved on the next tick", () => {
  const t = telemetry();
  const { out, state } = budget(
    t,
    [open("demo-new"), expand("demo-new", 4)],
    inventory(t),
    1,
  );
  assert.deepEqual(out, [open("demo-new")]);
  assert.equal(state.alloc[0].q, 1);
  assert.equal(state.alloc.length, 1);
});

test("the ore planner values only producible equipment and respects storage", () => {
  const design = [{ code: "S", p: 2, a: 1, r: 0, v: 10000 }];
  const x = best(
    { pgms: 100 },
    { structural_parts: 10, avionics: 2 },
    design,
    0,
    { room: 3 },
  );
  assert.ok(Math.abs(x.S - 2) < 1e-8);
  assert.ok(Math.abs(x.stoP - 3) < 1e-8);
  assert.equal(best({}, {}, design, 0).S, 0);
  assert.equal(worth({}).v, 0);
  assert.ok(worth({ metals: 10000, silicon: 10000, rare_earths: 10000 }).v > 0);
});

test("the simplex finds the best feasible allocation on a known small case", () => {
  assert.deepEqual(
    lp(
      [3, 2],
      [
        [1, 1],
        [1, 0],
        [0, 1],
      ],
      [4, 2, 3],
    ),
    { v: 10, x: [2, 2] },
  );
});

test("drills pick the shortest ore supply, and working recipes can stay put", () => {
  const blocks = [
    { id: "left", w: 5, job: "parts" },
    { id: "right", w: 5, job: "avio" },
  ];
  assert.deepEqual(
    assign(blocks, { parts: 1, avio: 1 }, (b) => b.job),
    { left: "parts", right: "avio" },
  );
  assert.deepEqual(
    dig(
      blocks,
      { metals: 10, silicon: 5 },
      { metals: 100, silicon: 1 },
      () => 1,
      () => null,
    ),
    { left: "silicon", right: "metals" },
  );
  assert.deepEqual(
    dig(
      blocks,
      { metals: 1 },
      { metals: 80 },
      () => 1,
      () => null,
    ),
    {},
  );
});

test("freight estimates stay within fuel and payload caps", () => {
  const p = { dry: 45, load: 20, land: 12, cap: 110, ve: 4.6405 };
  const ship = { dry_mass_t: 45, cargo_capacity_t: 70 };
  assert.ok(shipFuel(p, 1.8) < shipFuel(p, 2.8));
  assert.equal(shipFuel(p, 7), p.cap);
  assert.ok(dvOf(p, ship, 50) > dvOf(p, ship, 25));
  assert.equal(loadPer(ship, 1.8, 100, 0.04), ship.cargo_capacity_t);
  assert.ok(loadPer(ship, 2.4, 45, 0.04) < ship.cargo_capacity_t);
});

test("the last free slots wait for a pad, and an urgent request goes first", () => {
  const t = telemetry();
  const hold = () => ({ ...inventory(t), free: 2 });
  const orders = [open("demo-1"), open("RX Pad demo-120")];
  const hot = new Map([["RX Pad demo-120", 230.6]]);
  const kept = budget(t, orders, hold(), 250, new Set(), { reserve: 2 });
  assert.deepEqual(kept.out, []);
  const paid = budget(t, orders, hold(), 250, new Set(), { reserve: 2, hot });
  assert.deepEqual(
    paid.out.map((a) => a.label),
    ["RX Pad demo-120"],
  );
});

test("a request that keeps being turned away moves ahead of an equal newcomer", () => {
  const waits = new Map([["demo-G", { first: 0, last: 19, priority: 200 }]]);
  const t = telemetry();
  const orders = [open("other-G1.20"), open("demo-G1.20")];
  const run = (o) =>
    budget(t, orders, { ...inventory(t), free: 1 }, 250, new Set(), o).out.map(
      (a) => a.label,
    );
  assert.deepEqual(run({}), ["other-G1.20"]);
  assert.deepEqual(run({ waits }), ["demo-G1.20"]);
  assert.ok(!waits.has("demo-G") && waits.has("other-G"));
});

test("an urgent claim holds its slot through a tick in which it does not ask", () => {
  const waits = new Map([
    ["RX Pad demo-", { first: 10, last: 18, priority: 230 }],
  ]);
  const t = telemetry();
  const run = (o) =>
    budget(
      t,
      [open("demo-G1.20")],
      { ...inventory(t), free: 1 },
      250,
      new Set(),
      o,
    );
  assert.equal(run({}).out.length, 1);
  assert.equal(run({ waits }).out.length, 0);
  assert.equal(run({ waits }).stats.claims, 1);
});

test("a block that keeps its neighbours warm is not recycled", () => {
  const t = telemetry();
  const scrap = [{ kind: "scrap_assembly", assembly_id: "a" }];
  const r = budget(t, scrap, inventory(t), 250, new Set(), {
    keepWarm: (a) => a.id === "a",
  });
  assert.deepEqual(r.out, []);
  assert.equal(r.stats.cold, 1);
  assert.deepEqual(budget(t, scrap, inventory(t)).out, scrap);
});

test("worn blocks compete with new ones for the same parts", () => {
  const design = [{ code: "S", p: 2, a: 1, r: 0, v: 10000 }];
  const stock = { structural_parts: 10, avionics: 5 };
  const x = best({}, stock, design, 0, { repair: { parts: 4, gain: 40000 } });
  assert.ok(Math.abs(x.repair - 4) < 1e-6 && Math.abs(x.S - 3) < 1e-6);
  const poor = best({}, stock, design, 0, { repair: { parts: 4, gain: 4000 } });
  assert.ok(Math.abs(poor.S - 5) < 1e-6);
});

test("units go into a half-filled block before a new slot is paid for", () => {
  const ds = [
    { id: "x", p: 1, a: 1, r: 0, v: 100 },
    { id: "y", p: 1, a: 1, r: 0, v: 110 },
  ];
  const stock = { p: 500, a: 500, r: 0 };
  const half = [{ blueprint_id: "x", health: 1, unit_count: 9800 }];
  assert.deepEqual(affordable(ds, stock, 90, 500), [0, 500]);
  assert.deepEqual(affordable(ds, stock, 90, 500, half), [200, 300]);
  assert.deepEqual(affordable(ds, stock, 200, 500), [0, 0]);
});
