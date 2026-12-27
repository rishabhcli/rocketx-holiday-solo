// The same planner runs against the fixture or one current company snapshot.
import fs from "node:fs";
import { act, api, DIR, required, whoami, log } from "./lib.mjs";
import { growth, endgame } from "./policy.mjs";
const cfg = {
  site: required("RX_SITE"),
  idle: required("RX_IDLE"),
  blueprint: required("RX_BLUEPRINT"),
};
const mode = process.argv[2] || "preview";
if (!["preview", "run"].includes(mode)) throw Error("Expected preview or run");
if (mode === "run" && process.env.RX_WRITE !== "enable")
  throw Error("Company writes disabled");
await whoami();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const file = DIR + "mission.json";
let saved = fs.existsSync(file)
  ? JSON.parse(fs.readFileSync(file, "utf8"))
  : { company: required("RX_COMPANY_ID"), tick: -1, nodes: {} };
if (saved.company !== required("RX_COMPANY_ID"))
  throw Error("Use a separate working directory per company");
const until = Date.now() + Number(process.env.RX_MAX_HOURS || 5) * 3600000;
async function cycle() {
  const res = await api("/v1/company/telemetry?compact=1", { timeout: 60000 });
  const t = res.json;
  if (
    !res.ok ||
    !t.assemblies ||
    !t.inventories ||
    !Number.isSafeInteger(t.tick)
  )
    throw Error("No valid snapshot");
  if (t.tick <= saved.tick) return;
  const next = structuredClone(saved),
    batches = [];
  next.tick = t.tick;
  const nodes = [
    ...new Set(
      Object.values(t.assemblies)
        .filter(
          (a) =>
            !a.in_transit &&
            /^ast_/.test(a.node_id) &&
            /^RX Seed/.test(a.label),
        )
        .map((a) => a.node_id),
    ),
  ].sort();
  for (const node of nodes) {
    const plan = endgame(t, node, cfg.idle, saved.nodes[node]);
    next.nodes[node] = plan.state;
    batches.push(...plan.batches);
  }
  // Once a colony switches to processing, don't restart replication there.
  const grow = growth(
    {
      ...t,
      assemblies: Object.values(t.assemblies).filter(
        (a) => !next.nodes[a.node_id]?.stage,
      ),
    },
    cfg,
  );
  batches.push(...grow.batches);
  const summary = {
    tick: t.tick,
    mode,
    nodes: nodes.map((n) => ({
      stage: next.nodes[n].stage,
      units: next.nodes[n].last.units,
    })),
    batches: batches.map((b) => [b.tag, b.actions.length]),
  };
  console.log(JSON.stringify(summary));
  if (mode === "preview") return;
  for (const [i, b] of batches.entries()) {
    const key = `holiday-${t.tick}-${i}-${b.tag}`;
    const result = await act(key, b.actions);
    if (result.status !== 200) throw Error("Review local action claim " + key);
    if (i + 1 < batches.length) await sleep(5600);
  }
  fs.writeFileSync(file + ".tmp", JSON.stringify(next));
  fs.renameSync(file + ".tmp", file);
  saved = next;
  log("plan", summary);
}
if (mode === "preview") {
  await cycle();
} else {
  const lock = DIR + "mission.lock";
  fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  try {
    do {
      await cycle();
      // Heartbeat for agent/supervisor.mjs, written even when the tick has not moved.
      fs.writeFileSync(
        DIR + "mission.status.json",
        JSON.stringify({ pid: process.pid, tick: saved.tick }),
      );
      await sleep(20000);
    } while (Date.now() < until);
  } finally {
    fs.rmSync(lock, { force: true });
  }
}
