// Keeps the recorder and the mission loop running. A part is restarted when its process is gone or its
// status file goes quiet. Sends no game actions itself.
//
//   node agent/supervisor.mjs                      recorder only
//   RX_WRITE=enable node agent/supervisor.mjs      recorder and mission loop
//
// The mission loop stays down while any batch in private/claims has no recorded result. Restarting it
// would plan the same builds again under a new key, so that case waits for a person.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export function decide(
  p,
  now,
  { cooldown = 180000, window = 3600000, max = 6 } = {},
) {
  if (p.finished) return "finished";
  const beat = Math.max(p.startedAt || 0, p.beatAt || 0);
  if (p.running && now - beat <= p.maxQuiet) return "ok";
  if (p.blocked) return p.running ? "stop" : "blocked";
  const recent = p.starts.filter((t) => now - t < window);
  if (recent.length >= max) return "give up";
  if (p.starts.length > 1 && now - p.starts.at(-1) < cooldown) return "wait";
  return p.running ? "restart" : "start";
}

export function unresolved(dir) {
  const claims = path.join(dir, "claims");
  if (!fs.existsSync(claims)) return [];
  return fs
    .readdirSync(claims)
    .filter((f) => f.endsWith(".json"))
    .filter((f) => {
      try {
        return !JSON.parse(fs.readFileSync(path.join(claims, f), "utf8"))
          .result;
      } catch {
        return true;
      }
    });
}

// A lock left by a process that no longer exists is cleared. One held by a live process is left alone.
export function clearStaleLock(file) {
  let pid;
  try {
    const text = fs.readFileSync(file, "utf8"),
      j = JSON.parse(text);
    pid = Number(j?.pid ?? j);
  } catch {
    return false;
  }
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (e) {
    if (e.code !== "ESRCH") return false;
  }
  fs.rmSync(file, { force: true });
  return true;
}

export function supervise(
  parts,
  { dir, every = 15000, log = console.log, limits } = {},
) {
  const state = parts.map((p) => ({ ...p, starts: [], running: false }));
  const start = (p) => {
    if (p.lock) clearStaleLock(path.join(dir, p.lock));
    const child = spawn(process.execPath, p.args, {
      stdio: p.stdio || "inherit",
    });
    p.child = child;
    p.running = true;
    p.startedAt = Date.now();
    p.starts.push(p.startedAt);
    child.once("exit", (code) => {
      if (p.child !== child) return;
      p.running = false;
      p.finished = code === 0 && !p.stopping;
      p.stopping = false;
      log(p.name + " exited with " + code);
    });
  };
  const stop = (p) => {
    if (p.stopping) return;
    p.stopping = true;
    const child = p.child;
    child.kill("SIGTERM");
    setTimeout(
      () => child.exitCode === null && child.kill("SIGKILL"),
      5000,
    ).unref();
  };
  const step = () => {
    for (const p of state) {
      try {
        p.beatAt = fs.statSync(path.join(dir, p.status)).mtimeMs;
      } catch {
        p.beatAt = 0;
      }
      p.blocked = p.writes && unresolved(dir).length > 0;
      const verdict = decide(p, Date.now(), limits);
      if (verdict !== p.verdict) log(p.name + ": " + verdict);
      p.verdict = verdict;
      if (verdict === "start") start(p);
      // The next pass starts it again, once the old process has really gone.
      else if (verdict === "restart" || verdict === "stop") stop(p);
    }
  };
  step();
  const timer = setInterval(step, every);
  return {
    state,
    close() {
      clearInterval(timer);
      for (const p of state) if (p.running) stop(p);
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = (f) => fileURLToPath(new URL(f, import.meta.url));
  const parts = [
    {
      name: "recorder",
      args: [here("./recorder.mjs")],
      status: "recorder.status.json",
      lock: "recorder.lock",
      maxQuiet: 120000,
    },
  ];
  if (process.env.RX_WRITE === "enable")
    parts.push({
      name: "mission",
      args: [here("./mission.mjs"), "run"],
      status: "mission.status.json",
      lock: "mission.lock",
      maxQuiet: 240000,
      writes: true,
    });
  const s = supervise(parts, { dir: here("../private/") });
  for (const sig of ["SIGINT", "SIGTERM"])
    process.once(sig, () => {
      s.close();
      setTimeout(() => process.exit(0), 6000);
    });
}
