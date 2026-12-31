import assert from "node:assert/strict";
import test from "node:test";
import { partsFloor, repairCost, repairQueue } from "../agent/repairs.mjs";
import { charge, holdBuilds } from "../agent/batteries.mjs";
import {
  hidden,
  keepNotes,
  orphans,
  reachable,
} from "../agent/blackout.mjs";
import {
  heatBudget,
  heatNeed,
  keepsWarm,
  panelsNeeded,
} from "../agent/warmth.mjs";
import {
  fillTicks,
  fuelRate,
  keepFilling,
  leaveLight,
  overstock,
  oxygenRoom,
  parkedProgram,
} from "../agent/hydrogen.mjs";
import { buildable, rest } from "../agent/orders.mjs";
import { leastLoad } from "../agent/freight.mjs";
import { budget, inventory } from "../agent/budget.mjs";
import {
  padPlan,
  padStock,
  padsInUse,
  readyHands,
} from "../agent/pads.mjs";
import { abandoned, lastWorkshop } from "../agent/recycle.mjs";
import { plannedFleets, storageUnits } from "../agent/reserves.mjs";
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

test("launch rocks keep hulls for the next fleets and let repairs have the rest", () => {
  assert.equal(partsFloor(5e4), 5e4);
  // nothing on the rock to make parts from: the whole plan stays reserved
  assert.equal(partsFloor(2e6), 2e6);
  assert.equal(partsFloor(2e6, { metals: 1e7 }), 2e6);
  const some = partsFloor(2e6, { metals: 1.2e6, refined_rare: 2e5 });
  assert.equal(Math.round(some), 1e6);
  const rich = { metals: 1e8, rare_earths: 1e8 };
  assert.equal(partsFloor(2e6, {}, rich), 1.2e5);
});

test("no new block goes up where the batteries are nearly empty", () => {
  const cells = { ...blueprints.block, battery_capacity_kwh: 2000 };
  const at = (battery_kwh, extra = {}) => {
    const t = world([asm("old", "block", { battery_kwh, ...extra })]);
    return { ...t, blueprints: { ...blueprints, block: cells } };
  };
  const batch = [
    { kind: "build_assembly", blueprint_id: "block", node_id: node, label: "n" },
    { kind: "set_policy", assembly_id: "n", enabled: true },
    { kind: "expand_facility", assembly_id: "old", add_units: 5 },
    { kind: "build_assembly", blueprint_id: "shop", node_id: node, label: "s" },
  ];
  assert.equal(charge(at(1e5), node).share, 0.5);
  assert.deepEqual(holdBuilds(at(1e5), batch).actions, batch);
  // a workshop may still go up: it is what brings the panels
  const cold = holdBuilds(at(2e4), batch);
  assert.deepEqual(cold.actions, [batch[3]]);
  assert.deepEqual(cold.held, [node, node]);
  // no reading is no reason to stop
  const dark = at(0, { link_tier: "occluded_blackout" });
  assert.deepEqual(holdBuilds(dark, batch).actions, batch);
});

test("a rock behind the Sun keeps its notes, and lost ones are found again", () => {
  const away = { link_tier: "occluded_blackout" },
    closed = {
      policy: { enabled: false },
      site_autonomy_program_id: "parked",
    };
  const store = (id, extra) => asm(id, "store", { ...closed, ...extra });
  const t = world([
    store("here"),
    store("forgotten"),
    store("far", { node_id: "ast_far", ...away }),
  ]);
  t.blueprints = {
    ...blueprints,
    store: { id: "store", name: "RX Value Store", cargo_capacity_t: 100 },
  };
  const notes = {
    here: { node },
    gone: { node },
    far: { node: "ast_far" },
    unseen: { node: "ast_far" },
  };
  assert.deepEqual([...hidden(t)], ["ast_far"]);
  const k = keepNotes(notes, t);
  assert.deepEqual(Object.keys(k.notes), ["here", "far", "unseen"]);
  assert.deepEqual(k.dropped, ["gone"]);
  assert.deepEqual(orphans(t, k.notes, "parked"), ["forgotten"]);
  const open = (assembly_id) => ({ kind: "set_policy", assembly_id });
  const r = reachable(t, [open("here"), open("far")]);
  assert.deepEqual(r.send, [open("here")]);
  assert.deepEqual(r.wait, [open("far")]);
});

test("a cooled store keeps its cooler while fuel is in it, even on low batteries", () => {
  const store = asm("store", "cold"),
    block = asm("block", "block");
  const at = (lh2) => {
    const t = world([store, block], { lh2 });
    const cold = { id: "cold", name: "RX Value H24X" };
    return { ...t, blueprints: { ...blueprints, cold } };
  };
  const programs = { cooled: "cold", plain: "park", lowPower: "dark" };
  const low = { ...programs, lowBattery: true };
  assert.equal(parkedProgram(at(5e5), store, low), "cold");
  assert.equal(parkedProgram(at(5e5), block, low), "dark");
  assert.equal(parkedProgram(at(1e3), store, low), "dark");
  assert.equal(parkedProgram(at(1e3), store, programs), "cold");
  assert.equal(parkedProgram(at(5e5), block, programs), "park");
});

test("a workshop called up for a launch is not put back to rest", () => {
  const wake = (assembly_id) => [
    { kind: "bind_site_autonomy", assembly_id, program_id: "work" },
    { kind: "set_policy", assembly_id, enabled: true },
  ];
  const batch = [
    ...wake("yard"),
    ...wake("idle"),
    { kind: "repair_assembly", assembly_id: "idle" },
  ];
  const r = rest(batch, new Set(["yard", "idle"]), new Set(["yard"]));
  assert.deepEqual(r.actions, [batch[0], batch[1], batch[4]]);
  assert.deepEqual([...r.resting], ["idle"]);
});

test("a build nobody can carry out is dropped before it takes a slot, then retried later", () => {
  const batch = [
    {
      kind: "build_assembly",
      node_id: node,
      label: "panels",
      use_local_fabrication: true,
    },
    { kind: "set_policy", assembly_id: "panels", enabled: true },
  ];
  const dead = world([asm("shop", "shop", { last_power_ratio: 0 })]);
  const live = world([asm("shop", "shop")]);
  const first = buildable(dead, batch);
  assert.deepEqual(first.actions, []);
  assert.deepEqual(first.dropped, ["panels"]);
  assert.deepEqual(first.tried, { [node]: 100 });
  // power is back, but the rock waits its turn
  const soon = buildable({ ...live, tick: 129 }, batch, first.tried);
  assert.deepEqual(soon.actions, []);
  assert.deepEqual(soon.tried, first.tried);
  const later = buildable({ ...live, tick: 130 }, batch, first.tried);
  assert.deepEqual(later.actions, batch);
  assert.deepEqual(buildable(live, batch).actions, batch);
});

test("storage is built only from what the planned fleets leave over", () => {
  const each = { load: 1000, ice: 5000, parts: 100, avionics: 10 };
  const trip = { cargo: 2500, inbound: 600, ice: 1e5, windowIn: 900, each };
  assert.equal(plannedFleets(trip), 3);
  assert.equal(plannedFleets({ ...trip, ice: 12000 }), 2);
  assert.equal(plannedFleets({ ...trip, windowIn: undefined }), 0);
  assert.equal(plannedFleets({ ...trip, windowIn: 20000 }), 0);
  const block = { cargo_capacity_t: 100, fab_parts_t: 1, fab_avionics_t: 0.1 };
  const store = { used: 500, total: 1000, lack: 1e5, block, each };
  const stock = { structural_parts: 400, avionics: 1000 };
  assert.equal(storageUnits(stock, store), 320);
  assert.equal(storageUnits(stock, { ...store, fleets: 3 }), 100);
  assert.equal(storageUnits(stock, { ...store, fleets: 5 }), 0);
  // about to overflow: room comes first
  const full = { ...store, used: 990, fleets: 5 };
  assert.equal(storageUnits(stock, full), 320);
});

test("a plant with little ice in store is only as fast as its drill", () => {
  assert.equal(fuelRate(250, { stored: 1e6, dug: 0 }), 250);
  const slow = fuelRate(250, { stored: 0, dug: 910 });
  assert.ok(Math.abs(slow - 100) < 1e-9);
  assert.equal(fuelRate(250, { stored: 0, dug: 9100 }), 250);
  assert.ok(fuelRate(250, { stored: 1e5, dug: 910 }) > slow);
  // a slower plant has to start earlier
  assert.ok(fillTicks(5e4, slow) > fillTicks(5e4, 250));
});

test("a ship on the last ice waits only while the wait can pay off", () => {
  const last = { missing: 9000, stored: 97000, rate: 150, left: 220 };
  assert.equal(keepFilling(last), true);
  assert.equal(keepFilling({ ...last, left: 5 }), false);
  assert.equal(keepFilling({ ...last, stored: 20000 }), false);
  assert.equal(keepFilling({ ...last, rate: 0 }), false);
});

test("the last workshop stays while a ship needs it", () => {
  const shop = asm("shop", "shop"),
    ship = asm("RXE-demo", "ship");
  assert.equal(lastWorkshop(world([shop]), shop), false);
  assert.equal(lastWorkshop(world([shop, ship]), shop), true);
  assert.equal(lastWorkshop(world([shop, ship]), ship), false);
  const transits = { f: { to_node: node, arrive_tick: 500 } };
  assert.equal(lastWorkshop(world([shop], {}, { transits }), shop), true);
  const other = asm("other", "shop");
  assert.equal(lastWorkshop(world([shop, ship, other]), shop), false);
  const wreck = asm("other", "shop", { health: 0.1 });
  assert.equal(lastWorkshop(world([shop, ship, wreck]), shop), true);
});

test("a parked ship is given up only after a long time without a mission", () => {
  const t = {
    ...world([
      asm("RXE-old", "ship"),
      asm("RXE-busy", "ship"),
      asm("RXE-new", "ship"),
      asm("RXE-dark", "ship", { link_tier: "occluded_blackout" }),
      asm("shop", "shop"),
    ]),
    tick: 9000,
  };
  const seen = { "RXE-old": 0, "RXE-busy": 0, "RXE-dark": 0, shop: 0 };
  const ids = abandoned(t, new Set(["RXE-busy"]), seen).map((a) => a.id);
  assert.deepEqual(ids, ["RXE-old"]);
});

test("a ship that cannot be filled in time leaves with a lighter load", () => {
  const late = { aboard: 500, needed: 1000, rate: 10, sinceClose: 10 };
  assert.equal(leaveLight(late), true);
  assert.equal(leaveLight({ ...late, sinceClose: 0 }), false);
  assert.equal(leaveLight({ ...late, sinceClose: 30 }), false);
  // the next window is close, or the plant can still finish the job
  assert.equal(leaveLight({ ...late, next: 100 }), false);
  assert.equal(leaveLight({ ...late, rate: 100 }), false);
  assert.equal(leaveLight({ ...late, stored: 600 }), false);
  assert.equal(leaveLight({ ...late, aboard: 990 }), false);
});

test("oxygen is loaded in step with the hydrogen aboard", () => {
  assert.ok(Math.abs(oxygenRoom(100, 0) - 630) < 1e-9);
  assert.equal(oxygenRoom(100, 700), 0);
  assert.equal(oxygenRoom(0, 0), 0);
});

test("a ship carries enough to stay heavy for its engines", () => {
  const ship = { dry_mass_t: 40 },
    thrust = 9000;
  const load = leastLoad(ship, thrust);
  assert.ok(load > 0);
  const weight = (ship.dry_mass_t + load + 8) * 9.807;
  assert.ok(Math.abs(thrust / weight - 4.5) < 1e-9);
  assert.equal(leastLoad({ dry_mass_t: 400 }, thrust), 0);
});

test("a pad stays while ships use the rock, with nothing remembered", () => {
  const pad = asm("pad", "pad");
  assert.deepEqual(padsInUse(world([pad])), []);
  assert.deepEqual(padsInUse(world([pad]), [node]), ["pad"]);
  assert.deepEqual(padsInUse(world([pad, asm("RXE-demo", "ship")])), ["pad"]);
  const transits = { f: { to_node: node, arrive_tick: 900 } };
  assert.deepEqual(padsInUse(world([pad], {}, { transits })), ["pad"]);
  const away = { f: { to_node: "ast_other", arrive_tick: 900 } };
  assert.deepEqual(padsInUse(world([pad], {}, { transits: away })), []);
});

test("one worn rig is repaired or replaced before a landing needs a pad", () => {
  const types = { ...blueprints, rig: { id: "rig", fab_rate: 1 } };
  const rig = (health) => asm("rig", "rig", { unit_count: 1, health });
  const at = (health, stock, payload_kits = {}) => ({
    ...world([rig(health)], stock, { payload_kits }),
    blueprints: types,
  });
  const stock = { structural_parts: 20, avionics: 2 };
  const spare = { k: { id: "k", blueprint_id: "rig", node_id: node } };
  assert.equal(readyHands(at(1, stock), node, "rig"), null);
  assert.deepEqual(readyHands(at(0.25, stock), node, "rig"), {
    kind: "repair_assembly",
    assembly_id: "rig",
  });
  assert.equal(readyHands(at(0.25, {}, spare), node, "rig").kit_id, "k");
  assert.equal(readyHands(at(0.25, {}), node, "rig"), null);
  // the pad planner does not count on a worn rig either
  const landing = { f: { to_node: node, arrive_tick: 110 } };
  const dear = (t) => ({ ...t, transits: landing });
  assert.equal(padPlan(dear(at(1, stock)), blueprints.pad).bare.length, 0);
  assert.equal(padPlan(dear(at(0.25, stock)), blueprints.pad).bare.length, 1);
});

test("a pad is asked for before its rock goes behind the Sun", () => {
  const stock = { structural_parts: 20, avionics: 2 };
  const t = world([asm("shop", "shop")], stock, {
    transits: { f: { to_node: node, arrive_tick: 300 } },
  });
  assert.deepEqual(padPlan(t, blueprints.pad).actions, []);
  const early = { dusk: { [node]: 120 } };
  const p = padPlan(t, blueprints.pad, early);
  assert.equal(p.actions[0].label, "RX Pad demo-300");
  assert.deepEqual(
    padPlan(t, blueprints.pad, { dusk: { [node]: 200 } }).actions,
    [],
  );
  assert.deepEqual(
    padPlan(t, blueprints.pad, { dusk: { [node]: 400 } }).actions,
    [],
  );
});

test("a workshop does not grow out of the pad that a landing needs", () => {
  const transits = { f: { to_node: node, arrive_tick: 400 } };
  const stock = { structural_parts: 100, avionics: 20 };
  const t = world([asm("shop", "shop")], stock, { transits });
  const grow = [
    {
      kind: "expand_facility",
      assembly_id: "shop",
      add_units: 50,
      use_local_fabrication: true,
    },
  ];
  const units = (w) =>
    budget(w, grow, inventory(w), 250, new Set(), {
      padStock: padStock(w, blueprints.pad),
    }).out[0]?.add_units ?? 0;
  assert.equal(budget(t, grow, inventory(t)).out[0].add_units, 5);
  // 8 t a pad with the margin leaves 80 t of the 100 for the workshop
  assert.equal(units(t), 4);
  assert.equal(units({ ...t, transits: {} }), 5);
  const pad = asm("pad", "pad");
  assert.equal(units(world([asm("shop", "shop"), pad], stock, { transits })), 5);
  const kits = { k: { id: "k", blueprint_id: "pad", node_id: node } };
  assert.equal(units({ ...t, payload_kits: kits }), 5);
});

test("a rock short of parts gets the light pad", () => {
  const light = { id: "light", fab_parts_t: 3, fab_avionics_t: 0.2 };
  const at = (structural_parts) =>
    world([asm("shop", "shop")], { structural_parts, avionics: 2 }, {
      transits: { f: { to_node: node, arrive_tick: 110 } },
    });
  const built = (parts, o) =>
    padPlan(at(parts), blueprints.pad, o).actions[0]?.blueprint_id;
  assert.equal(built(20, { light }), "pad");
  assert.equal(built(5, { light }), "light");
  assert.equal(built(5), undefined);
  assert.equal(built(1, { light }), undefined);
});
