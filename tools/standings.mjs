// Appends RocketX's current row from the public all-time NEV board to examples/standings.json.
// Public endpoint only: no token or company credentials. Skips duplicate ticks.
import { readFileSync, writeFileSync } from "node:fs";
const file = new URL("../examples/standings.json", import.meta.url);
const name = process.env.RX_PUBLIC_NAME || "RocketX";
const res = await fetch("https://space-race.durableintel.com/v1/leaderboard", { signal: AbortSignal.timeout(20000) });
if (!res.ok) throw Error("leaderboard " + res.status);
const lb = await res.json();
const row = lb.leaderboard.find((r) => r.score.name === name);
if (!row || !Number.isSafeInteger(lb.tick)) throw Error("no row for " + name);
const rows = JSON.parse(readFileSync(file, "utf8"));
const next = {
  tick: lb.tick,
  rank: row.rank,
  nev: Math.round(row.score.net_economic_value),
  offEarth: Math.round(row.score.physical_off_earth_assets_value),
};
if (rows.at(-1)?.tick >= next.tick) process.exit(0);
rows.push(next);
writeFileSync(file, JSON.stringify(rows, null, 2) + "\n");
console.log(JSON.stringify(next));
