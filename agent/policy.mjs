// Extracted from the Holiday manager and endgame loops. The caller owns I/O.
const CAP = 10000,
  PARTS = 17.6,
  AV = 2.8,
  MAXBUILD = 60,
  BUDGET = 200;
export function growth(t, { blueprint: C2, site: SW }) {
  if (!C2 || !SW) throw Error("Missing seed configuration");
  const seeds = Object.values(t.assemblies).filter(
    (a) =>
      String(a.node_id).startsWith("ast_") &&
      !a.in_transit &&
      /RX Seed/.test(a.label || ""),
  );
  const batches = [],
    status = {};
  const send = (actions, tag) => batches.push({ tag, actions });
  const hot = seeds.filter((a) => (a.hardware?.bus_temp_k || 0) > 388);
  if (hot.length) {
    send(
      hot.map((a) => ({
        kind: "set_policy",
        assembly_id: a.assembly_id || a.id,
        duty_cycle: 0.0,
      })),
      "cool",
    );
    status.lastErr = "thermal cut " + hot.map((a) => a.label).join(",");
  }
  // build as many as each colony's pool funds (multi-node)
  let used = 0;
  const byNode = {};
  for (const a of Object.values(t.assemblies))
    if (
      !a.in_transit &&
      /RX Seed/.test(a.label || "") &&
      String(a.node_id).startsWith("ast_")
    )
      (byNode[a.node_id] = byNode[a.node_id] || []).push(a);
  const allNums = Object.values(t.assemblies).map((a) =>
    Number(((a.label || "").match(/C2-(\d+)/) || [])[1] || 0),
  );
  let n = Math.max(1, ...allNums);
  status.nodes = {};
  for (const [node, list] of Object.entries(byNode)) {
    const iv = (t.inventories || {})[node] || {};
    const pa = iv.structural_parts || 0,
      avn = iv.avionics || 0;
    const kk = Math.min(
      Math.floor(pa / PARTS),
      Math.floor(avn / AV),
      MAXBUILD,
      Math.floor((BUDGET - used) / 3),
    );
    status.nodes[node] = {
      asm: list.length,
      u: list.reduce((x, a) => x + a.unit_count, 0),
      parts: +pa.toFixed(1),
      av: +avn.toFixed(1),
      build: kk,
    };
    if (kk > 0) {
      const acts = [];
      for (let i = 0; i < kk; i++) {
        n++;
        const label = "RX Seed C2-" + n;
        acts.push(
          {
            kind: "build_assembly",
            blueprint_id: C2,
            node_id: node,
            use_local_fabrication: true,
            label,
          },
          { kind: "bind_site_autonomy", assembly_id: label, program_id: SW },
          {
            kind: "configure_von_neumann",
            assembly_id: label,
            enabled: true,
            target_units: CAP,
          },
        );
      }
      send(acts, "build");
      used += acts.length;
    }
  }

  // Restore a low target only if replication is still enabled.
  const fix = seeds.filter(
    (a) =>
      a.policy &&
      a.policy.von_neumann_mode === true &&
      (a.policy.von_neumann_target_units || CAP) < CAP,
  );
  status.stuck = fix.length;
  const room = Math.max(0, BUDGET - used);
  if (fix.length && room > 0)
    send(
      fix
        .slice(0, room)
        .map((a) => ({
          kind: "configure_von_neumann",
          assembly_id: a.assembly_id || a.id,
          enabled: true,
          target_units: CAP,
        })),
      "restore",
    );
  return { batches, status };
}
export function endgame(
  t,
  NODE,
  idleProgram,
  previous = { stage: 0, streak: 0, hist: [] },
) {
  if (!NODE || !idleProgram) throw Error("Missing node or idle program");
  const KEEP = 60,
    AVFRAC = 0.45,
    st = structuredClone(previous),
    batches = [];
  const sendAll = (tag, actions) => {
    for (let i = 0; i < actions.length; i += 240)
      batches.push({ tag, actions: actions.slice(i, i + 240) });
  };
  if (st.stage === 3 || st.last?.tick >= t.tick) return { state: st, batches };
  const seeds = Object.values(t.assemblies).filter(
    (a) => a.node_id === NODE && !a.in_transit && /RX Seed/.test(a.label || ""),
  );
  const inv = (t.inventories || {})[NODE] || {};
  const units = seeds.reduce((s, a) => s + a.unit_count, 0);
  const starved = seeds.filter((a) =>
    /starved/.test(a.last_output_note || ""),
  ).length;
  const frac = seeds.length ? starved / seeds.length : 0;
  st.last = {
    tick: t.tick,
    asm: seeds.length,
    units,
    starvedFrac: +frac.toFixed(2),
    metals: Math.round(inv.metals || 0),
    re: Math.round(inv.rare_earths || 0),
    parts: Math.round(inv.structural_parts || 0),
    av: Math.round(inv.avionics || 0),
    pgms: Math.round(inv.pgms || 0),
  };
  st.hist.push(st.last);
  st.hist = st.hist.slice(-60);
  if (st.stage === 0 && units >= 3000) {
    if (frac >= 0.8 && (inv.metals || 0) < 5) {
      st.streak++;
    } else st.streak = 0;
    if (st.streak >= 4) {
      const sorted = seeds.slice().sort((a, b) => b.unit_count - a.unit_count);
      const keep = new Set(
        sorted
          .filter((a) => /C2-/.test(a.label))
          .slice(-KEEP)
          .map((a) => a.assembly_id || a.id),
      );
      const feeders = sorted.filter((a) => !keep.has(a.assembly_id || a.id));
      const tot = feeders.reduce((s, a) => s + a.unit_count, 0);
      let avU = 0;
      const acts = [];
      for (const a of feeders) {
        const id = a.assembly_id || a.id;
        const toAv = avU < AVFRAC * tot;
        if (toAv) avU += a.unit_count;
        acts.push(
          { kind: "configure_von_neumann", assembly_id: id, enabled: false },
          {
            kind: "set_policy",
            assembly_id: id,
            enabled: true,
            recipe: toAv ? "fabricate_avionics" : "refine_rare_earths",
            extract_target: "rare_earths",
            duty_cycle: 1.0,
          },
        );
      }
      sendAll("s1", acts);
      st.stage = 1;
      st.stage1Tick = t.tick;
      st.streak = 0;
    }
  } else if (st.stage === 1 && t.tick - st.stage1Tick > 8) {
    if (frac >= 0.8 && (inv.rare_earths || 0) < 5) {
      st.streak++;
    } else st.streak = 0;
    if (st.streak >= 3) {
      const feeders = seeds.filter(
        (a) => a.policy && a.policy.von_neumann_mode === false,
      );
      sendAll(
        "s2",
        feeders.map((a) => ({
          kind: "set_policy",
          assembly_id: a.assembly_id || a.id,
          extract_target: "pgms",
          recipe: "fabricate_avionics",
          duty_cycle: 1.0,
        })),
      );
      st.stage = 2;
      st.stage2Tick = t.tick;
      st.streak = 0;
    }
  } else if (st.stage === 2 && t.tick - st.stage2Tick > 10) {
    const pg = inv.pgms || 0;
    const dep =
      seeds.filter((a) => /depleted|standby/.test(a.last_output_note || ""))
        .length / Math.max(1, seeds.length);
    if (st.lastPg != null && pg - st.lastPg < 1 && dep >= 0.8) {
      st.streak++;
    } else st.streak = 0;
    st.lastPg = pg;
    if (st.streak >= 3) {
      sendAll(
        "idle",
        seeds
          .filter((a) => a.site_autonomy_program_id !== idleProgram)
          .map((a) => ({
            kind: "bind_site_autonomy",
            assembly_id: a.assembly_id || a.id,
            program_id: idleProgram,
          })),
      );
      st.stage = 3;
      st.idleTick = t.tick;
    }
  }

  return { state: st, batches };
}
