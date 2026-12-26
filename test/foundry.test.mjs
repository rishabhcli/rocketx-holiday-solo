import assert from "node:assert/strict";
import test from "node:test";
import { budget, inventory } from "../agent/budget.mjs";
import { best, assign, dig } from "../agent/foundry.mjs";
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
