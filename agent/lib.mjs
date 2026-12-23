import fs from "node:fs";
import { fileURLToPath } from "node:url";
process.umask(0o077);
export const SITE = "https://space-race.durableintel.com";
export const DIR = fileURLToPath(new URL("../private/", import.meta.url));
export function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw Error("Set " + name + " first");
  return value;
}
const token = () => required("SPACERACE_API_TOKEN");
export function init() {
  token();
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
}
const scrub = (s) =>
  String(s).replace(
    /(?:sr-|wst-|dik_|ghp_|sk-)[a-zA-Z0-9._-]{4,}/g,
    "[redacted]",
  );
export function log(kind, obj) {
  fs.appendFileSync(
    DIR + "ledger.ndjson",
    scrub(JSON.stringify({ at: new Date().toISOString(), kind, ...obj })) +
      "\n",
  );
}
export async function api(
  route,
  { method = "GET", body, timeout = 20000 } = {},
) {
  if (!/^\/v1\/company\/[a-zA-Z0-9_?=&./-]+$/.test(route))
    throw Error("Unexpected route");
  if (
    method !== "GET" &&
    route !== "/v1/company/ws-ticket" &&
    (!identified || process.env.RX_WRITE !== "enable")
  )
    throw Error("Company writes disabled");
  const r = await fetch(SITE + route, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
    headers: {
      Authorization: "Bearer " + token(),
      "X-Spacerace-Source": "custom",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    j = { raw: text.slice(0, 2000) };
  }
  return { status: r.status, ok: r.ok, json: j };
}
export async function pub(route) {
  const r = await fetch(SITE + route, { signal: AbortSignal.timeout(20000) });
  return r.json();
}
let identified = false;
export async function whoami() {
  init();
  const id = required("RX_COMPANY_ID"),
    name = required("RX_COMPANY_NAME");
  const r = await api("/v1/company/whoami");
  if (!r.ok || r.json.company_id !== id || r.json.name !== name)
    throw Error("Company mismatch");
  identified = true;
  return r.json;
}
// Send one batch with a deterministic idempotency key. Records claim before and result after. Never resends a key that has a result.
export async function act(key, actions) {
  if (!identified || process.env.RX_WRITE !== "enable")
    throw Error("Company writes disabled");
  if (!/^[a-zA-Z0-9_-]+$/.test(key)) throw Error("Invalid key");
  const f = DIR + "claims/" + key + ".json";
  fs.mkdirSync(DIR + "claims", { recursive: true });
  if (fs.existsSync(f)) {
    const prev = JSON.parse(fs.readFileSync(f));
    if (JSON.stringify(actions) !== JSON.stringify(prev.actions))
      throw Error("Key already claimed for different actions");
    if (prev.result) return prev.result;
    throw Error("Check receipts for unresolved claim " + key);
  }
  fs.writeFileSync(
    f,
    JSON.stringify({ key, actions, claimedAt: new Date().toISOString() }),
    { flag: "wx" },
  );
  log("claim", { key, actions });
  const r = await api("/v1/company/actions", {
    method: "POST",
    body: { actions, idempotency_key: key },
    timeout: 30000,
  });
  const rec = {
    key,
    actions,
    claimedAt: new Date().toISOString(),
    result: { status: r.status, json: r.json },
  };
  fs.writeFileSync(f, JSON.stringify(rec));
  log("result", { key, status: r.status, json: r.json });
  return rec.result;
}
let cursorFile = DIR + "cursor.json";
export async function stream(after) {
  const a =
    after ??
    (fs.existsSync(cursorFile)
      ? JSON.parse(fs.readFileSync(cursorFile)).seq
      : 0);
  const r = await api("/v1/company/stream?after_seq=" + a + "&limit=1000");
  return r.json;
}
export function saveCursor(seq) {
  fs.writeFileSync(cursorFile, JSON.stringify({ seq }));
}
