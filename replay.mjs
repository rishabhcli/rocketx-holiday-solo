import { readFileSync } from "node:fs";
import { growth, endgame } from "./agent/policy.mjs";
import { depart, arrive, refuel } from "./agent/flight.mjs";
import { colony, node, config, kit, orbit } from "./examples/fixture.mjs";
import { transfer } from "./agent/lambert.mjs";
import { repairPlan } from "./agent/recovery.mjs";
import { best } from "./agent/foundry.mjs";
import { dvOf, shipFuel } from "./agent/freight.mjs";
import { outlook, pickWindows } from "./agent/windows.mjs";
import { repairQueue } from "./agent/repairs.mjs";
const rows = JSON.parse(
  readFileSync(new URL("./examples/standings.json", import.meta.url)),
);
const flights = JSON.parse(
  readFileSync(new URL("./examples/transfers.json", import.meta.url)),
);
const out = [];
function line(section, text) {
  out.push({ section, text });
}
const transfers = refuel(orbit, config).filter(
  (a) => a.kind === "transfer_propellant",
);
const flight = depart(orbit, kit, node, 650, config).at(-1);
const landed = structuredClone(orbit);
landed.assemblies[0].node_id = node;
const deployment = arrive(landed, { ...kit, node_id: node }, node, config.site);
line("Flight", `Orbital propellant transfers: ${transfers.length}`);
line(
  "Flight",
  `Departure: ${flight.transfer_mode} / ${flight.kits.length} kit aboard`,
);
line("Flight", `Landing: ${deployment[0].kind} + ${deployment[1].kind}`);
line(
  "Flight",
  `Replication target: ${deployment[2].target_units.toLocaleString("en-US")} units`,
);
const sample = colony();
const g = growth(sample, config);
line(
  "Replication",
  `Parts: ${sample.inventories[node].structural_parts} t / avionics: ${sample.inventories[node].avionics} t`,
);
line("Replication", `New assemblies: ${g.status.nodes[node].build}`);
for (const a of g.batches[0].actions.slice(0, 3))
  line("Replication", a.kind + "  " + (a.label || a.assembly_id));
let state;
const names = [
  "Grow",
  "Refine rare earths and make avionics",
  "Mine platinum-group metals",
  "Idle depleted equipment",
];
for (let tick = 1; tick <= 32; tick++) {
  const t = colony(tick);
  if (state?.stage >= 1)
    for (const a of t.assemblies.slice(0, 4)) a.policy.von_neumann_mode = false;
  if (state?.stage >= 2)
    for (const a of t.assemblies) a.last_output_note = "depleted";
  const plan = endgame(t, node, config.idle, state);
  if (!state || state.stage !== plan.state.stage)
    line(
      "Depletion",
      `Step ${String(tick).padStart(2, "0")}   ${names[plan.state.stage]}`,
    );
  state = plan.state;
}
const sick = colony();
sick.assemblies.forEach((a, i) => {
  a.blueprint_id = config.blueprint;
  a.health = i < 16 ? 0.99 : 0.85;
});
sick.inventories[node] = {};
const fix = repairPlan(sick, node, { [config.blueprint]: 22.6 });
line(
  "Recovery",
  `Scrap ${fix.scrap.length} healthy seeds, repair ${fix.repair.length}`,
);
for (const f of flights.flown) {
  const t = transfer(flights.earth, f.target, f.departTick, f.tofTicks);
  line(
    "Transfer planner",
    `${f.name}: ${Math.round(t.total * 1000)} m/s planned, ${f.serverDvMs} m/s flown`,
  );
}
const foundry = best(
  { pgms: 100 },
  { structural_parts: 10, avionics: 2 },
  [{ code: "S", p: 2, a: 1, r: 0, v: 10000 }],
  0,
  { room: 3 },
);
line(
  "Foundry",
  "Build " +
    Math.floor(foundry.S + 1e-8) +
    " units and store " +
    Math.round(foundry.stoP) +
    " t of platinum-group metals",
);
const returnPlan = { dry: 45, load: 20, land: 12, cap: 110, ve: 4.6405 };
const ship = { dry_mass_t: 45 };
const dv = dvOf(returnPlan, ship, 50);
line(
  "Freight",
  "Return burn budget: " +
    dv.toFixed(2) +
    " km/s; fuel for a 1.5 km/s leg: " +
    shipFuel(returnPlan, 1.5).toFixed(1) +
    " t",
);
const body = flights.flown[0];
const plan = pickWindows(
  outlook(flights.earth, body.target, body.departTick),
  body.departTick,
  4,
);
for (const w of plan.windows.slice(0, 3))
  line(
    "Launch windows",
    `Ticks ${w.from} to ${w.to}: ${w.best.burn.toFixed(2)} km/s, ${w.best.tof} ticks to Earth`,
  );
const worn = {
  tick: 1,
  blueprints: { demo: { fab_parts_t: 30, fab_avionics_t: 4, fab_rate: 1 } },
  inventories: { [node]: { structural_parts: 700 } },
  assemblies: Object.fromEntries(
    [1, 0.95, 0.85, 0.8].map((health, i) => [
      "block-" + i,
      {
        id: "block-" + i,
        node_id: node,
        blueprint_id: "demo",
        unit_count: 100,
        health,
        cost_basis: 1e9,
      },
    ]),
  ),
};
const fixes = repairQueue(worn, node);
line(
  "Repairs",
  `${fixes.out.length} of 3 worn blocks repaired, ${Math.round(fixes.partsLeft)} t of parts left`,
);
for (const r of rows.slice(-8))
  line(
    "Public scores",
    `${r.tick}   #${r.rank}   $${r.nev.toLocaleString("en-US")}`,
  );
if (process.argv.includes("--json")) console.log(JSON.stringify(out));
else {
  console.log("RocketX / Holiday Space Race");
  console.log(
    "Offline policy run with synthetic inputs. Scores are public snapshots.",
  );
  let prev;
  for (const { section, text } of out) {
    if (section !== prev) console.log("\n" + section);
    console.log("  " + text);
    prev = section;
  }
}
