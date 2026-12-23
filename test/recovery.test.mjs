import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transfer, earliestArrival } from "../agent/lambert.mjs";
import { repairPlan, rebind, faultCount } from "../agent/recovery.mjs";
import { targets, schedule } from "../agent/expand.mjs";
const flights = JSON.parse(readFileSync(new URL("../examples/transfers.json", import.meta.url)));
const node = "ast_home";
function fleet(healths) {
  const assemblies = {};
  healths.forEach((h, i) => {
    assemblies["asm-" + i] = {
      assembly_id: "asm-" + i, label: "RX Seed C2-" + i, node_id: node, in_transit: false,
      blueprint_id: "c2", unit_count: 10, health: h, site_autonomy_program_id: "old",
      active_fault: h < 0.9 ? { anomaly_code: "drilling_load" } : null,
    };
  });
  return { assemblies, inventories: { [node]: { structural_parts: 0, metals: 0 } } };
}
test("the planner matches two departures the server flew", () => {
  for (const f of flights.flown) {
    const t = transfer(flights.earth, f.target, f.departTick, f.tofTicks);
    assert.ok(Math.abs(t.total * 1000 - f.serverDvMs) < 10, f.name);
  }
});
test("earliest arrival respects the delta-v cap", () => {
  const f = flights.flown[0];
  const best = earliestArrival(flights.earth, f.target, f.departTick - 40, 6.0, { horizon: 120 });
  assert.ok(best && best.dv <= 6.0);
  assert.equal(best.arrive, best.depart + best.tof);
  assert.equal(earliestArrival(flights.earth, f.target, f.departTick, 1.0, { horizon: 30 }), null);
});
test("every seed moves to the fault-clearing program once", () => {
  const t = fleet([0.99, 0.8]);
  assert.equal(faultCount(t), 1);
  assert.equal(rebind(t, "fix").length, 2);
  for (const a of Object.values(t.assemblies)) a.site_autonomy_program_id = "fix";
  assert.deepEqual(rebind(t, "fix"), []);
});
test("healthiest seeds are scrapped first, only until repairs are paid for", () => {
  const t = fleet([0.99, 0.98, 0.97, 0.6, 0.5]);
  const p = repairPlan(t, node, { c2: 22.6 });
  assert.deepEqual(p.scrap, ["asm-0"]);
  assert.deepEqual(p.repair, ["asm-1", "asm-2", "asm-3", "asm-4"]);
  assert.ok(p.partsAfterScrap >= p.partsNeeded);
  t.inventories[node].structural_parts = 10000;
  assert.deepEqual(repairPlan(t, node, { c2: 22.6 }).scrap, []);
});
test("targets are ordered by arrival and the schedule fits the cash", () => {
  const ast = flights.flown.map((f, i) => ({
    id: "body" + i, capturable: true, remaining_reserves_t: (i + 1) * 1e6, spectral_class: "S", orbital_elements: f.target,
  }));
  const list = targets(ast, flights.earth, 117900, { cap: 6.0, horizon: 120 });
  assert.ok(list.length >= 1);
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].arrive <= list[i].arrive);
  assert.equal(schedule(list, 3e6).length, 0);
  const s = schedule(list, 10e6);
  assert.ok(s.every((x) => x.launchTick === x.depart - 6));
});
