import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  clearStaleLock,
  decide,
  supervise,
  unresolved,
} from "../agent/supervisor.mjs";

const part = (o) => ({
  running: true,
  startedAt: 0,
  beatAt: 0,
  maxQuiet: 1000,
  starts: [0],
  ...o,
});

test("a dead process starts, a quiet one restarts, a healthy one is left alone", () => {
  assert.equal(decide(part({ beatAt: 9500 }), 10000), "ok");
  assert.equal(decide(part({}), 10000), "restart");
  assert.equal(decide(part({ running: false }), 10000), "start");
  assert.equal(
    decide(part({ running: false, finished: true }), 10000),
    "finished",
  );
});

test("restarts are spaced out and give up after repeated failures", () => {
  assert.equal(
    decide(part({ running: false, starts: [0, 9000] }), 10000),
    "wait",
  );
  const many = [1, 2, 3, 4, 5, 6].map((x) => x * 200000);
  assert.equal(
    decide(part({ running: false, starts: many }), 1500000),
    "give up",
  );
});

test("an unresolved order keeps the writer down", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rx-"));
  fs.mkdirSync(path.join(dir, "claims"));
  fs.writeFileSync(
    path.join(dir, "claims/a.json"),
    JSON.stringify({ result: { status: 200 } }),
  );
  assert.deepEqual(unresolved(dir), []);
  fs.writeFileSync(
    path.join(dir, "claims/b.json"),
    JSON.stringify({ key: "b" }),
  );
  assert.deepEqual(unresolved(dir), ["b.json"]);
  assert.equal(
    decide(part({ running: false, blocked: true }), 10000),
    "blocked",
  );
  assert.equal(decide(part({ blocked: true }), 10000), "stop");
  fs.rmSync(dir, { recursive: true });
});

test("only a dead owner's lock is cleared", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rx-")),
    lock = path.join(dir, "x.lock");
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
  assert.equal(clearStaleLock(lock), false);
  assert.ok(fs.existsSync(lock));
  fs.writeFileSync(lock, "99999999");
  assert.equal(clearStaleLock(lock), true);
  assert.ok(!fs.existsSync(lock));
  fs.rmSync(dir, { recursive: true });
});

test("a crashed worker comes back and a clean exit stays finished", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rx-")),
    script = path.join(dir, "worker.mjs");
  // fails on the first run, finishes on the second
  fs.writeFileSync(
    script,
    `import fs from "node:fs"; const f = ${JSON.stringify(path.join(dir, "runs"))};
     fs.appendFileSync(f, "x"); process.exit(fs.readFileSync(f, "utf8").length > 1 ? 0 : 1);`,
  );
  const s = supervise(
    [
      {
        name: "worker",
        args: [script],
        status: "worker.status.json",
        maxQuiet: 60000,
        stdio: "ignore",
      },
    ],
    { dir, every: 20, log: () => {} },
  );
  try {
    for (let i = 0; i < 400 && !s.state[0].finished; i++)
      await new Promise((r) => setTimeout(r, 20));
    assert.equal(s.state[0].finished, true);
    assert.equal(fs.readFileSync(path.join(dir, "runs"), "utf8"), "xx");
  } finally {
    s.close();
    fs.rmSync(dir, { recursive: true });
  }
});
