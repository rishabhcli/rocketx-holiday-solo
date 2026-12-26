import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { launch, refuel, depart, arrive } from "../agent/flight.mjs";
import { growth, endgame } from "../agent/policy.mjs";
import { act } from "../agent/lib.mjs";
import { colony, config, orbit, kit, node } from "../examples/fixture.mjs";
const tick = (t) => colony(t);
test("one carrier and three tankers launch with weather holds enabled", () => {
  const launches = launch(config).filter((a) => a.kind === "launch_transit");
  assert.equal(launches.length, 4);
  assert.ok(launches.every((a) => !a.weather_override));
});
test("propellant transfers leave room in the carrier", () => {
  const a = refuel(orbit, config)[0];
  assert.ok(Math.abs(a.lox_tonnes + a.lh2_tonnes - 68.5) < 0.002);
});
test("no empty or misplaced payload can depart", () => {
  for (const bad of [
    null,
    {},
    { ...kit, node_id: node },
    { ...kit, label: "other" },
  ])
    assert.throws(() => depart(orbit, bad, node, 650, config), /kit/);
  const a = depart(orbit, kit, node, 650, config).at(-1);
  assert.deepEqual(a.kits, [kit.id]);
  assert.equal(a.tof_hours, 5616);
});
test("wait for touchdown, deploy the kit before recycling the carrier", () => {
  const t = structuredClone(orbit);
  t.assemblies[0].node_id = node;
  t.assemblies[0].in_transit = true;
  assert.deepEqual(arrive(t, kit, node, config.site), []);
  t.assemblies[0].in_transit = false;
  assert.throws(() => arrive(t, kit, node, config.site));
  const a = arrive(t, { ...kit, node_id: node }, node, config.site);
  assert.deepEqual(
    a.map((x) => x.kind),
    [
      "deploy_kit",
      "bind_site_autonomy",
      "configure_von_neumann",
      "scrap_assembly",
    ],
  );
});
test("one local build needs both inputs, a site binding and a replication target", () => {
  const t = colony();
  const i = t.inventories[node];
  i.avionics = 2.79;
  assert.equal(growth(t, config).batches.length, 0);
  i.avionics = 2.8;
  const a = growth(t, config).batches[0].actions;
  assert.equal(a.length, 3);
  assert.equal(a[0].label, a[1].assembly_id);
  assert.equal(a[2].target_units, 10000);
  assert.equal(a[0].use_local_fabrication, true);
});
test("independent pools share the 200-action build budget", () => {
  const t = colony();
  t.assemblies[0].node_id = "ast_second";
  t.inventories[node] = t.inventories.ast_second = {
    avionics: 10000,
    structural_parts: 10000,
  };
  const g = growth(t, config);
  assert.equal(g.batches.length, 2);
  assert.deepEqual(
    g.batches.map((b) => b.actions.length),
    [180, 18],
  );
  const names = g.batches.flatMap((b) =>
    b.actions.filter((x) => x.label).map((x) => x.label),
  );
  assert.equal(new Set(names).size, 66);
});
test("a hot seed receives a zero-duty command", () => {
  const t = colony();
  t.assemblies[0].hardware.bus_temp_k = 389;
  const a = growth(t, config).batches[0];
  assert.equal(a.tag, "cool");
  assert.equal(a.actions[0].duty_cycle, 0);
});
test("duplicate observations cannot advance starvation counters", () => {
  const s = endgame(tick(1), node, config.idle).state;
  assert.equal(endgame(tick(1), node, config.idle, s).state.streak, 1);
  const t = tick(2);
  t.inventories[node].metals = 15;
  assert.equal(endgame(t, node, config.idle, s).state.streak, 0);
});
test("four starved readings leave 60 C2s and switch the remaining four", () => {
  let p;
  for (let t = 1; t <= 4; t++)
    p = endgame(tick(t), node, config.idle, p?.state);
  assert.equal(p.state.stage, 1);
  assert.equal(p.batches[0].actions.length, 8);
  assert.deepEqual(
    new Set(p.batches[0].actions.map((a) => a.recipe).filter(Boolean)),
    new Set(["fabricate_avionics", "refine_rare_earths"]),
  );
});
test("a depleted site is idled once, with bounded batch sizes", () => {
  const t = colony(55, 501);
  for (const a of t.assemblies) a.last_output_note = "depleted";
  const s = { stage: 2, stage2Tick: 12, streak: 2, lastPg: 100, hist: [] };
  const p = endgame(t, node, config.idle, s);
  assert.equal(p.state.stage, 3);
  assert.deepEqual(
    p.batches.map((b) => b.actions.length),
    [240, 240, 21],
  );
  assert.deepEqual(endgame(t, node, config.idle, p.state).batches, []);
});
test("no implicit live writes", async () => {
  await assert.rejects(act("test", []), /disabled/);
});
test("the replay needs no credentials, network or private files", () => {
  const run = execFileSync(process.execPath, ["replay.mjs", "--json"], {
    env: {},
    encoding: "utf8",
  });
  const rows = JSON.parse(run);
  assert.ok(rows.some((r) => r.text.includes("Mine platinum")));
  assert.ok(rows.some((r) => r.text.includes("Idle depleted")));
  assert.ok(rows.some((r) => r.section === "Foundry" && r.text.includes("Build 2 units")));
  assert.ok(rows.some((r) => r.section === "Freight" && r.text.includes("1.5 km/s leg")));
  assert.equal(rows.at(-1).section, "Public scores");
});
