// RocketX stream recorder: single writer of private/packets.ndjson + private/cursor.json.
// WS primary, REST backfill on lag/gaps, epoch-aware, capped backoff, bounded runtime.
import fs from "node:fs";
import { api, DIR, SITE, log, whoami } from "./lib.mjs";
await whoami();
const PK = DIR + "packets.ndjson",
  CUR = DIR + "cursor.json",
  HB = DIR + "recorder.status.json",
  LOCK = DIR + "recorder.lock";
const MAX_MS = Number(process.env.RX_MAX_HOURS || 12) * 3600e3,
  t0 = Date.now();
const scrub = (s) =>
  String(s).replace(
    /(?:sr-|wst-|dik_|ghp_|sk-)[a-zA-Z0-9._-]{4,}/g,
    "[redacted]",
  );
// single instance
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
let cur = { epoch: null, seq: 0 };
try {
  const c = JSON.parse(fs.readFileSync(CUR, "utf8"));
  cur = { epoch: c.epoch ?? null, seq: c.seq || 0 };
} catch {}
const seen = new Set();
let stats = {
  written: 0,
  dups: 0,
  gaps: 0,
  reconnects: 0,
  epochResets: 0,
  lastTick: null,
  lastPacketAt: null,
};
function save() {
  fs.writeFileSync(CUR, JSON.stringify(cur));
  fs.writeFileSync(
    HB,
    JSON.stringify({
      pid: process.pid,
      at: new Date().toISOString(),
      cur,
      stats,
    }),
  );
}
function ingest(p, source) {
  if (p == null || p.seq == null) return;
  const k = (cur.epoch ?? 0) + ":" + p.seq;
  if (seen.has(k) || p.seq <= cur.seq) {
    stats.dups++;
    return;
  }
  if (cur.seq && p.seq > cur.seq + 1) {
    stats.gaps++;
    log("stream_gap", { from: cur.seq, to: p.seq, source });
  }
  seen.add(k);
  if (seen.size > 50000) {
    seen.clear();
  }
  fs.appendFileSync(
    PK,
    scrub(JSON.stringify({ ...p, epoch: cur.epoch, src: source })) + "\n",
  );
  cur.seq = p.seq;
  stats.written++;
  stats.lastTick = p.tick ?? stats.lastTick;
  stats.lastPacketAt = new Date().toISOString();
}
async function backfill(reason) {
  for (let i = 0; i < 20; i++) {
    const r = await api(
      "/v1/company/stream?after_seq=" + cur.seq + "&limit=1000",
    );
    if (!r.ok) {
      log("backfill_fail", { status: r.status, reason });
      return;
    }
    const j = r.json;
    if (
      cur.epoch != null &&
      j.stream_epoch != null &&
      j.stream_epoch !== cur.epoch
    ) {
      epochReset(j.stream_epoch, "rest");
    }
    if (cur.epoch == null) cur.epoch = j.stream_epoch ?? 0;
    if (
      j.buffer_evicted_before_seq &&
      cur.seq &&
      cur.seq < j.buffer_evicted_before_seq - 1
    ) {
      stats.gaps++;
      log("stream_gap_evicted", {
        have: cur.seq,
        evicted_before: j.buffer_evicted_before_seq,
      });
    }
    for (const p of j.packets || []) ingest(p, "rest");
    save();
    if (!j.has_more) break;
  }
}
function epochReset(ep, src) {
  stats.epochResets++;
  log("epoch_reset", { from: cur.epoch, to: ep, src, lastSeq: cur.seq });
  cur = { epoch: ep, seq: 0 };
}
let backoff = [500, 1000, 2000, 5000],
  bi = 0;
async function connect() {
  if (Date.now() - t0 > MAX_MS) {
    log("recorder_exit", { reason: "max_runtime" });
    fs.rmSync(LOCK, { force: true });
    process.exit(0);
  }
  await backfill("connect").catch((e) => log("backfill_err", { e: String(e) }));
  const tk = await api("/v1/company/ws-ticket", { method: "POST" }).catch(
    (e) => ({ ok: false, e }),
  );
  if (!tk.ok || !tk.json.ticket) {
    setTimeout(connect, backoff[Math.min(bi++, 3)]);
    return;
  }
  const ws = new WebSocket(
    SITE.replace("https", "wss") +
      "/ws/company/stream?ticket=" +
      tk.json.ticket +
      "&after_seq=" +
      cur.seq,
  );
  let alive = Date.now();
  const wd = setInterval(() => {
    if (Date.now() - alive > 30000) {
      try {
        ws.close();
      } catch {}
    }
  }, 5000);
  ws.onmessage = async (ev) => {
    alive = Date.now();
    bi = 0;
    let m;
    try {
      m = JSON.parse(ev.data);
    } catch {
      return;
    }
    if (m.type === "hello" || m.kind === "hello") {
      const ep = m.stream_epoch ?? m.data?.stream_epoch;
      const ls = m.latest_seq ?? m.data?.latest_seq;
      if (cur.epoch == null) cur.epoch = ep ?? 0;
      else if (ep != null && ep !== cur.epoch) epochReset(ep, "ws");
      else if (ls != null && ls < cur.seq)
        epochReset(ep ?? cur.epoch, "ws-seq");
      save();
      return;
    }
    if (m.type === "lagged" || m.kind === "lagged" || m.type === "lag") {
      await backfill("lagged");
      return;
    }
    if (Array.isArray(m.packets)) {
      for (const p of m.packets) ingest(p, "ws");
    } else ingest(m, "ws");
    if (stats.written % 20 === 0) save();
  };
  ws.onclose = () => {
    clearInterval(wd);
    stats.reconnects++;
    save();
    setTimeout(connect, backoff[Math.min(bi++, 3)]);
  };
  ws.onerror = () => {
    try {
      ws.close();
    } catch {}
  };
}
process.on("SIGTERM", () => {
  save();
  fs.rmSync(LOCK, { force: true });
  process.exit(0);
});
setInterval(save, 10000);
connect();
