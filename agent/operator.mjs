// RocketX operator: keeps desired P2P bids resting, records fills, enforces a cash floor. Bounded runtime, single instance.
// Desired orders in operator.orders.json: [{node,commodity,side,limit,qty}]. Only posts where we hold an operational assembly.
import fs from "node:fs";
import { api, act, whoami, DIR, log } from "./lib.mjs";
await whoami();
if (process.env.RX_WRITE !== "enable") throw Error("Company writes disabled");
const LOCK = DIR + "operator.lock",
  ST = DIR + "operator.status.json",
  CFG = DIR + "operator.orders.json";
const FLOOR = Number(process.env.RX_CASH_FLOOR || 20e6),
  MAX_ESCROW = Number(process.env.RX_MAX_ESCROW || 4e6),
  MAX_MS = Number(process.env.RX_MAX_HOURS || 12) * 3600e3,
  t0 = Date.now();
try {
  const o = JSON.parse(fs.readFileSync(LOCK, "utf8"));
  try {
    process.kill(o.pid, 0);
    console.error("already running", o.pid);
    process.exit(0);
  } catch {}
} catch {}
fs.writeFileSync(
  LOCK,
  JSON.stringify({ pid: process.pid, at: new Date().toISOString() }),
);
process.on("SIGTERM", () => {
  fs.rmSync(LOCK, { force: true });
  process.exit(0);
});

let status = {
  pid: process.pid,
  cycles: 0,
  posted: [],
  fills: [],
  lastErr: null,
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastFull = 0;
let lastMaint = 0;
async function maint() {
  if (Date.now() - lastMaint < 60000) return;
  lastMaint = Date.now();
  const t = (await api("/v1/company/telemetry?compact=1", { timeout: 30000 }))
    .json;
  if (!t.assemblies) return;
  const inv = t.inventories || {};
  const used = {};
  const batch = [];
  for (const a of Object.values(t.assemblies)) {
    const id = a.assembly_id || a.id,
      n = a.node_id;
    if (a.in_transit || !n || String(n).startsWith("earth")) continue;
    const h = a.health ?? 1;
    if (h >= 0.86 || h <= 0.05) continue;
    const parts = ((inv[n] || {}).structural_parts || 0) - (used[n] || 0);
    if (parts < 2.5) continue;
    used[n] = (used[n] || 0) + 3;
    batch.push({ kind: "repair_assembly", assembly_id: id });
    if (batch.length >= 8) break;
  }
  status.maint = { tick: t.tick, repairs: batch.map((b) => b.assembly_id) };
  if (batch.length) {
    const key = "rx4-maint-" + t.tick;
    const r = await act(key, batch);
    log("operator_maint", { key, batch, status: r.status });
  }
}
async function cycle() {
  const s = (await api("/v1/company/summary")).json;
  status.tick = s.tick;
  status.cash = s.cash_usd;
  status.nev = s.net_economic_value;
  status.escrow = s.escrowed_cash;
  status.resting = s.resting_order_count;
  const want = fs.existsSync(CFG)
    ? JSON.parse(fs.readFileSync(CFG, "utf8"))
    : [];
  if (!want.length) return;
  if ((s.resting_order_count || 0) >= want.length) return;
  if (Date.now() - lastFull < 90000) return;
  lastFull = Date.now();
  const t = (await api("/v1/company/telemetry?compact=0", { timeout: 30000 }))
    .json;
  if (!t.assemblies) return;
  const opNodes = new Set(
    Object.values(t.assemblies)
      .filter(
        (a) =>
          !a.in_transit &&
          a.node_id &&
          !String(a.node_id).startsWith("earth") &&
          (a.health ?? 1) > 0.05,
      )
      .map((a) => a.node_id),
  );
  const resting = Object.values(t.resting_orders || {});
  status.restingOrders = resting.map((o) => ({
    id: o.order_id || o.id,
    node: o.node_id,
    c: o.commodity,
    side: o.side,
    px: o.limit_price,
    rem: o.remaining_quantity ?? o.quantity,
    exp: o.expires_tick,
  }));
  const batch = [];
  for (const w of want) {
    if (!opNodes.has(w.node)) continue;
    const have = resting.find(
      (o) =>
        o.node_id === w.node &&
        o.commodity === w.commodity &&
        o.side === w.side &&
        (o.expires_tick == null || o.expires_tick - s.tick > 40),
    );
    if (have) continue;
    const cost = w.side === "buy" ? w.limit * w.qty : 0;
    if (
      s.cash_usd -
        cost -
        batch.reduce(
          (sum, a) => sum + (a.side === "buy" ? a.quantity * a.limit_price : 0),
          0,
        ) <
      FLOOR
    ) {
      status.lastErr = "floor would be breached for " + w.commodity;
      continue;
    }
    batch.push({
      kind: "post_market_order",
      node_id: w.node,
      commodity: w.commodity,
      side: w.side,
      limit_price: w.limit,
      quantity: w.qty,
      ttl_ticks: w.ttl || 1000,
    });
  }
  const add = batch.reduce(
    (a, b) => a + (b.side === "buy" ? b.limit_price * b.quantity : 0),
    0,
  );
  if (batch.length && (s.escrowed_cash || 0) + add > MAX_ESCROW) {
    status.lastErr = "escrow cap " + ((s.escrowed_cash || 0) + add);
    return;
  }
  if (batch.length) {
    const key = "rx4-op-" + s.tick;
    const r = await act(key, batch);
    status.posted.push({
      tick: s.tick,
      key,
      n: batch.length,
      status: r.status,
    });
    log("operator_post", { key, batch });
  }
}
function scanFills() {
  try {
    const lines = fs
      .readFileSync(DIR + "packets.ndjson", "utf8")
      .trim()
      .split("\n")
      .slice(-3000);
    status.fills = lines
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(
        (p) =>
          p && /fill|trade|order/.test(p.kind) && p.kind !== "action_receipt",
      )
      .slice(-20)
      .map((p) => ({
        t: p.tick,
        k: p.kind,
        d: JSON.stringify(p.data).slice(0, 200),
      }));
  } catch {}
}
while (Date.now() - t0 < MAX_MS) {
  try {
    await maint();
  } catch (e) {
    status.lastErr = "maint " + String(e).slice(0, 200);
  }
  try {
    await cycle();
    scanFills();
    status.cycles++;
    status.at = new Date().toISOString();
  } catch (e) {
    status.lastErr = String(e).slice(0, 300);
  }
  fs.writeFileSync(ST, JSON.stringify(status, null, 1));
  await sleep(20000);
}
fs.rmSync(LOCK, { force: true });
