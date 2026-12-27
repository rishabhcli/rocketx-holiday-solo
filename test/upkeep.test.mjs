import assert from "node:assert/strict";
import test from "node:test";
import { repairCost, repairQueue } from "../agent/repairs.mjs";
import {
  heatBudget,
  heatNeed,
  keepsWarm,
  panelsNeeded,
} from "../agent/warmth.mjs";
import { fillTicks, overstock } from "../agent/hydrogen.mjs";
import { padPlan } from "../agent/pads.mjs";
import { capacityFor, choose, fillLine, roomNeeded } from "../agent/doors.mjs";

const node = "ast_demo";
const blueprints = {
  shop: {
    id: "shop",
    name: "Workshop",
    fab_rate: 2,
    fab_parts_t: 20,
    fab_avionics_t: 3,
    power_gen_solar_kw: 900,
  },
  block: {
    id: "block",
    name: "RX Value Demo",
    fab_parts_t: 30,
    fab_avionics_t: 4,
  },
  pad: {
    id: "pad",
    name: "RX Pad",
    pad_capacity: 4,
    fab_parts_t: 8,
    fab_avionics_t: 0.5,
  },
  plant: { id: "plant", name: "Fuel plant", process_rate: 2 },
  ship: { id: "ship", name: "Demo ship", propellant_capacity_t: 700 },
};
const asm = (id, blueprint_id, extra = {}) => ({
  id,
  label: id,
  node_id: node,
  blueprint_id,
  unit_count: 100,
  health: 1,
  cost_basis: 1e9,
  policy: { enabled: true },
  ...extra,
});
const world = (list, inventory = {}, extra = {}) => ({
  tick: 100,
  blueprints,
  assemblies: Object.fromEntries(list.map((a) => [a.id, a])),
  inventories: { [node]: inventory },
  ...extra,
});

test("repairs go to the most value per tonne of parts and stop when the parts run out", () => {
  const worn = [
    asm("shop", "shop"),
    asm("cheap", "block", { health: 0.8, cost_basis: 5e8 }),
    asm("dear", "block", { health: 0.8, cost_basis: 5e9 }),
  ];
  const one = repairCost(blueprints.block, 100, 0.8).parts;
  const q = repairQueue(world(worn, { structural_parts: one * 1.5 }), node);
  assert.deepEqual(q.out, [{ kind: "repair_assembly", assembly_id: "dear" }]);
  assert.ok(q.partsLeft >= 0);
  const both = repairQueue(world(worn, { structural_parts: one * 2 }), node);
  assert.deepEqual(
    both.out.map((a) => a.assembly_id),
    ["dear", "cheap"],
  );
  const promised = { structural_parts: one };
  assert.equal(
    repairQueue(world(worn, { structural_parts: one * 1.5 }), node, {
      keep: promised,
    }).out.length,
    0,
  );
});

test("a rock without a powered workshop reports the loss and orders nothing", () => {
  const worn = asm("a", "block", { health: 0.5 });
  const dark = asm("shop", "shop", { last_power_ratio: 0 });
  const q = repairQueue(
    world([worn, dark], { structural_parts: 1e6, avionics: 1e6 }),
    node,
  );
  assert.equal(q.workshop, false);
  assert.deepEqual(q.out, []);
  assert.ok(Math.abs(q.lost - 4.4e8) < 1);
});

test("badly worn blocks need avionics and come back in 25-point steps", () => {
  const c = repairCost(blueprints.block, 100, 0.2);
  assert.equal(c.share, 0.25);
  assert.ok(c.avionics > 0);
  assert.equal(repairCost(blueprints.block, 100, 0.9).avionics, 0);
});

const rock = (now, a, e) => ({
  discovered_asteroids: {
    [node]: {
      id: node,
      state_vector: { helio_r_au: now },
      orbital_elements: { a, e },
    },
  },
});

test("the last panels on a rock are not recycled while finished blocks still need the heat", () => {
  const block = asm("block", "block", { unit_count: 1000 }),
    shop = asm("shop", "shop", { unit_count: 60 }),
    spare = asm("spare", "shop", { unit_count: 6000 });
  const t = world([block, shop], {}, rock(2.5, 2.5, 0));
  assert.equal(keepsWarm(t, shop), true);
  assert.equal(
    keepsWarm(world([block, shop, spare], {}, rock(2.5, 2.5, 0)), shop),
    false,
  );
  assert.equal(keepsWarm(world([shop], {}, rock(2.5, 2.5, 0)), shop), false);
});

test("panels are sized for the far end of the orbit", () => {
  assert.ok(heatNeed(4) > heatNeed(2.5));
  const t = world(
    [asm("block", "block", { unit_count: 5000 })],
    {},
    rock(2.4, 3, 0.2),
  );
  const h = heatBudget(t, node);
  assert.ok(Math.abs(h.far - 3.6) < 1e-9 && h.needFar > h.need);
  const n = panelsNeeded(t, node, { power_gen_solar_kw: 900 });
  assert.ok(
    n * ((900 / h.far ** 2) * 0.9 - heatNeed(h.far)) >= h.needFar * 1.12,
  );
  assert.equal(panelsNeeded(t, "ast_unknown", { power_gen_solar_kw: 900 }), 0);
});

test("the fuel plant stops once the parked ships could not load any more", () => {
  const plant = asm("plant", "plant", {
      policy: { enabled: true, recipe: "electrolyze_ice" },
    }),
    ship = asm("RXE-demo", "ship", { fuel_lh2_t: 0 });
  const at = (lh2) => overstock(world([plant, ship], { lh2 }), node);
  assert.equal(Math.round(at(0).limit), 19000);
  assert.deepEqual(at(18000).stop, []);
  assert.deepEqual(at(20000).stop, ["plant"]);
  assert.deepEqual(
    overstock(world([plant, ship], { lh2: 20000 }), node, { goal: 30000 }).stop,
    [],
  );
  assert.equal(fillTicks(1000, 0), Infinity);
  assert.ok(fillTicks(1000, 50) > fillTicks(1000, 50, 800));
});

test("every arrival gets one pad, and the most exposed rock is served first", () => {
  const stock = { structural_parts: 20, avionics: 2 };
  const t = world([asm("shop", "shop")], stock, {
    transits: { f: { to_node: node, arrive_tick: 110 } },
  });
  t.assemblies.far = asm("far", "shop", {
    node_id: "ast_rich",
    cost_basis: 9e9,
  });
  t.inventories.ast_rich = stock;
  t.transits.g = { to_node: "ast_rich", arrive_tick: 115 };
  const p = padPlan(t, blueprints.pad, { free: 1 });
  assert.equal(p.actions[0].node_id, "ast_rich");
  assert.deepEqual(
    p.bare.map((b) => b.node),
    [node],
  );
  // the label is tied to the arrival, so asking again next tick is the same request
  const again = padPlan({ ...t, tick: 101 }, blueprints.pad, { free: 1 });
  assert.equal(again.actions[0].label, p.actions[0].label);
  t.assemblies.pad = asm("pad", "pad", { node_id: "ast_rich" });
  const q = padPlan(t, blueprints.pad);
  assert.equal(q.covered, 1);
  assert.deepEqual([...q.rank.keys()], ["RX Pad demo-110"]);
});

test("a packed pad is used before parts are spent, and distant flights can wait", () => {
  const kits = { k: { id: "k", blueprint_id: "pad", node_id: node } };
  const t = world(
    [asm("shop", "shop")],
    {},
    {
      payload_kits: kits,
      transits: { f: { to_node: node, arrive_tick: 120 } },
    },
  );
  assert.equal(padPlan(t, blueprints.pad).actions[0].kind, "deploy_kit");
  t.transits.f.arrive_tick = 150;
  assert.deepEqual(padPlan(t, blueprints.pad).actions, []);
});

test("storage opens for work and closes again when the rock is quiet", () => {
  for (const stock of [1e6, 9e6, 6e7])
    assert.ok(fillLine(capacityFor(stock)) >= stock - 1);
  const blocks = [
    { id: "small", cap: 1e5, value: 1, open: false },
    { id: "large", cap: 1e6, value: 2, open: false },
    { id: "shop", cap: 1e6, value: 2, open: true, workshop: true },
  ];
  const total = 2.1e6;
  assert.equal(roomNeeded({ used: 5e5, total }), 0);
  const need = roomNeeded({ used: 5e5, total, active: true });
  assert.deepEqual(choose(blocks, need), {
    open: ["large"],
    close: ["shop"],
    have: 1e6,
  });
  assert.deepEqual(choose(blocks, 0).close, ["shop"]);
  assert.ok(roomNeeded({ used: 5e5, total, rate: 4e4, active: true }) > need);
  assert.equal(roomNeeded({ used: 2.2e6, total, rate: 4e4, active: true }), 0);
});
