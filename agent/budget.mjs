// Budget against the last observed world, including one accepted batch that may still be waiting for its execution tick.
// Take the prior batch and depleted nodes from the caller instead of loading live state.
//
// Options for budget():
//   hot       Map of label -> priority for requests that go ahead of the rest, such as landing pads
//   waits     Map kept by the caller between ticks. A request that keeps being turned away moves up slowly
//   reserve   assembly slots only a pad under an arrival may take
//   padStock  Map of node -> stock an expansion may not touch, because a landing there still needs its pad
//   keepWarm  (assembly) => true when recycling it would leave its neighbours without heat
const stem = (label) => label.replace(/[\d.]+$/, "");
const mat = {
  structural_parts: "fab_parts_t",
  avionics: "fab_avionics_t",
  refined_rare: "fab_rare_t",
  pgms: "fab_pgms_t",
  thorium_isotopes: "fab_thorium_t",
  zero_g_semiconductors: "fab_semiconductors_t",
};
export function inventory(t, prev = null) {
  const A = Object.values(t.assemblies),
    idx = {},
    base = {},
    bags = {},
    K = Object.fromEntries(
      Object.values(t.payload_kits || {}).map((k) => [k.id, k]),
    );
  for (const a of A) {
    const x = {
      id: a.id,
      bp: a.blueprint_id,
      node: a.node_id,
      n: a.unit_count || 0,
    };
    idx[a.id] = x;
    if (a.label) idx[a.label] = x;
  }
  const bag = (n) => (bags[n] ??= { ...t.inventories[n] });
  const debit = (node, bp, n) => {
    const b = t.blueprints[bp];
    if (!b || n <= 0) return;
    const v = bag(node);
    for (const [k, p] of Object.entries(mat))
      if (b[p] > 0) v[k] = Math.max(0, (v[k] || 0) - b[p] * n);
  };
  let wait = 0,
    prior = 0;
  const pending = new Set();
  if (prev && prev.tick + 1 === t.tick) {
    const observed = Object.fromEntries(
      Object.entries(idx).map(([id, a]) => [id, a.n]),
    );
    for (const a of prev.alloc) {
      const settled = a.kit
        ? !K[a.kit]
        : a.new
          ? !!idx[a.id]
          : observed[a.id] >= a.to;
      if (settled) continue;
      if (a.new) {
        prior++;
        pending.add(a.id);
        if (a.kit) pending.add(a.kit);
      } else if (idx[a.id]) idx[a.id].n += a.q;
      debit(a.node, a.bp, a.q);
      wait++;
    }
  }
  for (const n of Object.keys(t.inventories)) base[n] = bag(n);
  return {
    idx,
    base,
    bag,
    debit,
    K,
    pending,
    wait,
    prior,
    free: Math.max(0, 2048 - A.length - prior),
  };
}
export function budget(
  t,
  acts,
  hold,
  cap = 250,
  spentNodes = new Set(),
  { hot, waits, reserve = 0, padStock, keepWarm } = {},
) {
  const { idx, bag, debit, K, pending } = hold,
    B = t.blueprints,
    out = [],
    approved = new WeakMap(),
    skip = new Set(),
    s = {
      wait: hold.wait,
      prior: hold.prior,
      free: hold.free,
      clipped: 0,
      held: 0,
      dup: 0,
      opened: 0,
      trim: 0,
    },
    T = t.tick;
  const prod = (a) => a.kind === "build_assembly" || a.kind === "deploy_kit",
    flight = (a) =>
      /^RX(?:[WE]-|\s?Scope )/.test(a.label || a.assembly_id || ""),
    label = (a) => a.label || a.assembly_id;
  // Storage that a full rock asked for by name is wanted even when the rock has nothing left to process.
  const SP = spentNodes,
    asked = (id) => /-HD9\d+$/.test(t.assemblies[id]?.label || id || ""),
    isHold = (bp) => /^RX (Value H24X|Hold|Silo)/.test(B[bp]?.name || "");
  const drop = new Set(
    acts
      .filter(
        (a) =>
          a.kind === "build_assembly" &&
          a.label &&
          !asked(a.label) &&
          SP.has(a.node_id) &&
          isHold(a.blueprint_id),
      )
      .map((a) => a.label),
  );
  const usable = acts.filter(
    (a) =>
      !(
        drop.has(a.label) ||
        drop.has(a.assembly_id) ||
        (a.kind === "expand_facility" &&
          !asked(a.assembly_id) &&
          SP.has(idx[a.assembly_id]?.node) &&
          isHold(idx[a.assembly_id]?.bp))
      ),
  );
  const demands = {};
  for (const a of usable)
    if (a.kind === "expand_facility")
      demands[a.assembly_id] = (demands[a.assembly_id] || 0) + a.add_units;
  // a colony that has just landed on a big rock needs only a handful of slots to start compounding, so its first machines go ahead of finished blocks
  const crew = {},
    ore = {};
  for (const x of Object.values(t.assemblies))
    if (
      !x.in_transit &&
      x.unit_count > 0 &&
      !/Value|Pad|Silo|Hold|Tug|Haul|Ret /.test(
        B[x.blueprint_id]?.name || "Pad",
      )
    )
      crew[x.node_id] = (crew[x.node_id] || 0) + x.unit_count;
  for (const d of Object.values(t.discovered_asteroids || {}))
    ore[d.id] = Object.values(d.commodity_reserves_t || {}).reduce(
      (q, v) => q + (+v || 0),
      0,
    );
  const early = (n) =>
    (crew[n] || 0) < 900 && (ore[n] || 0) > 8e6
      ? Math.min(20, (ore[n] || 0) / 6e6)
      : -1;
  const list = [];
  let reserved = 0;
  for (const a of usable) {
    if (!prod(a) || a.packed) continue;
    if (flight(a) || !a.label) {
      reserved++;
      continue;
    }
    const b = B[a.blueprint_id || K[a.kit_id]?.blueprint_id];
    const nm = b?.name || "",
      q = 1 + (demands[a.label] || 0);
    const kn = K[a.kit_id]?.node_id,
      rich =
        kn &&
        (t.inventories[kn]?.structural_parts || 0) > 15000 &&
        (t.inventories[kn]?.avionics || 0) > 1500;
    let priority =
      a.kind === "deploy_kit"
        ? rich
          ? 200
          : 50
        : /-[GD]\d+\.\d+$|^RX Pad |-HD9\d+$/.test(a.label || "")
          ? 200
          : /^RX Value [MY]/.test(nm)
            ? 55 + Math.min(30, q / 100)
            : /Pad/.test(nm)
              ? 60
              : /^RX Value [BS]/.test(nm)
                ? 10 + Math.min(35, q / 150)
                : /Hold|Silo|Value H/.test(nm)
                  ? 35
                  : 40 + Math.min(13, q / 150);
    {
      const n = a.node_id || kn,
        e = n ? early(n) : -1;
      if (e >= 0 && priority < 100 && !/Value|Pad/.test(nm))
        priority =
          110 +
          e +
          (a.kind === "deploy_kit" ? -4 : /Silo|Hold/.test(nm) ? -2 : 0);
    }
    priority = Math.max(priority, hot?.get(a.label) ?? 0);
    if (waits) {
      const w = waits.get(stem(a.label));
      if (!w || T - w.last > 6)
        waits.set(stem(a.label), { first: T, last: T, priority });
      else {
        w.last = T;
        w.priority = priority;
        if (priority >= 150 && priority < 215.9)
          priority += Math.min(3.5, (T - w.first) / 80);
      }
    }
    if (idx[a.label] || pending.has(a.label) || pending.has(a.kit_id)) {
      skip.add(a.label);
      s.dup++;
      continue;
    }
    list.push({ lab: a.label, priority });
    if (priority >= 100) s.early = (s.early || 0) + 1;
  }
  // An urgent request that asks only every few ticks keeps its place in line in between.
  const claims = [...(waits || [])]
    .filter(
      ([k, w]) =>
        w.priority >= 228 &&
        T > w.last &&
        T - w.last <= 4 &&
        !list.some((q) => stem(q.lab) === k),
    )
    .map(([, w]) => w.priority);
  const kept = Math.max(
    0,
    reserve - list.filter((q) => q.priority >= 230.5).length,
  );
  s.claims = claims.length;
  let room = Math.max(0, hold.free - reserved),
    space = Math.max(
      0,
      room - claims.length - kept - Math.min(24, acts.want || 0),
    );
  s.want = acts.want || 0;
  for (const q of list.sort((x, y) => y.priority - x.priority)) {
    const open =
      room -
      claims.filter((p) => p > q.priority).length -
      (q.priority >= 230.5 ? 0 : kept);
    if (q.priority >= 100 ? open > 0 : space > 0) {
      room--;
      space--;
    } else {
      skip.add(q.lab);
      s.held++;
      (s.hl ??= []).push(q.lab);
    }
  }
  if (waits) {
    for (const q of list) if (!skip.has(q.lab)) waits.delete(stem(q.lab));
    for (const [k, w] of waits) if (T - w.last > 50) waits.delete(k);
  }
  const cover = (node, bp, grow = false) => {
    const b = B[bp];
    if (!b) return 0;
    const v = bag(node),
      keep = (grow && !(b.pad_capacity > 0) && padStock?.get(node)) || {};
    let m = 1e6;
    for (const [k, p] of Object.entries(mat))
      if (b[p] > 0)
        m = Math.min(
          m,
          Math.floor(((v[k] || 0) - (keep[k] || 0) + 1e-6) / b[p]),
        );
    return Math.max(0, m);
  };
  const seen = new Set(),
    growing = new Set(),
    gone = new Set(),
    fresh = new Map();
  for (const a of usable) {
    const lab = label(a);
    if (skip.has(lab)) continue;
    if (prod(a) && a.label && !a.packed && !flight(a)) {
      const kit = K[a.kit_id],
        bp = a.blueprint_id || kit?.blueprint_id,
        node = a.node_id || kit?.node_id;
      if (
        !bp ||
        !node ||
        seen.has(lab) ||
        (a.use_local_fabrication && cover(node, bp) < 1)
      ) {
        skip.add(lab);
        s.trim++;
        continue;
      }
      seen.add(lab);
      const q = a.use_local_fabrication ? 1 : 0;
      if (q) debit(node, bp, q);
      s.opened++;
      const x = {
        new: true,
        id: lab,
        bp,
        node,
        q,
        kit: a.kit_id,
        to: kit?.unit_count || 1,
      };
      approved.set(a, { ...x });
      fresh.set(lab, x);
      idx[lab] = { id: lab, bp, node, n: x.to };
    } else if (
      a.kind === "expand_facility" &&
      a.use_local_fabrication &&
      !flight(a)
    ) {
      const x = idx[a.assembly_id];
      if (!x || !B[x.bp] || gone.has(x.id)) {
        s.trim++;
        continue;
      }
      const b = B[x.bp];
      const limit =
        b.has_high_thrust ||
        b.has_ion_drive ||
        b.has_ntp_drive ||
        b.frame === "frame_mobile"
          ? 500
          : 10000;
      const q = Math.max(
        0,
        Math.min(a.add_units, limit - x.n, cover(x.node, x.bp, true)),
      );
      if (q < a.add_units) s.clipped++;
      if (!q) {
        s.trim++;
        continue;
      }
      debit(x.node, x.bp, q);
      x.n += q;
      growing.add(x.id);
      const action = { ...a, add_units: q };
      approved.set(action, { id: x.id, node: x.node, bp: x.bp, q, to: x.n });
      out.push(action);
      continue;
    } else if (a.kind === "scrap_assembly") {
      const x =
        keepWarm &&
        Object.values(t.assemblies).find((x) => x.id === a.assembly_id);
      if (x && keepWarm(x)) {
        s.cold = (s.cold || 0) + 1;
        continue;
      }
      if (growing.has(a.assembly_id) || gone.has(a.assembly_id)) {
        s.dup++;
        continue;
      }
      gone.add(a.assembly_id);
    } else if (a.kind === "consolidate_assemblies") {
      const ids = [a.primary_assembly_id, ...a.secondary_assembly_ids];
      if (ids.some((id) => growing.has(id) || gone.has(id))) {
        s.dup++;
        continue;
      }
      for (const id of ids) gone.add(id);
    }
    if (
      a.assembly_id &&
      gone.has(a.assembly_id) &&
      a.kind !== "scrap_assembly"
    ) {
      s.dup++;
      continue;
    }
    out.push(a);
  }
  // what each waiting build would put up at once if it had a slot
  const HV = [];
  for (const lab of s.hl || []) {
    const a = usable.find((x) => x.label === lab && prod(x));
    if (!a) continue;
    const bp = a.blueprint_id || K[a.kit_id]?.blueprint_id,
      node = a.node_id || K[a.kit_id]?.node_id;
    const u = Math.min(10000, 1 + (demands[lab] || 0), cover(node, bp));
    if (u > 0) HV.push(u * (B[bp]?.import_cost || 0) * 0.88);
  }
  HV.sort((x, y) => y - x);
  s.hv = +(HV.reduce((q, x) => q + x, 0) / 1e9).toFixed(1);
  s.hv1 = +((HV[0] || 0) / 1e9).toFixed(1);
  delete s.hl;
  // over the send limit: everything that is not an expansion goes first, then the expansions that add the most value
  if (out.length > cap) {
    const worth = (a) =>
      a.add_units *
      (B[idx[a.assembly_id]?.bp]?.import_cost || 0) *
      (fresh.has(a.assembly_id) ? 3 : 1);
    const ex = out
      .filter((a) => a.kind === "expand_facility")
      .sort((x, y) => worth(y) - worth(x));
    const rest = out.length - ex.length;
    const keep = new Set(ex.slice(0, Math.max(0, cap - rest)));
    let q = out.filter((a) => a.kind !== "expand_facility" || keep.has(a));
    if (q.length > cap) {
      let d = q.length - cap;
      q = q
        .reverse()
        .filter(
          (a) =>
            !(
              d > 0 &&
              a.kind === "set_policy" &&
              !fresh.has(a.assembly_id) &&
              d--
            ),
        )
        .reverse()
        .slice(0, cap);
    }
    s.cut = out.length - q.length;
    out.length = 0;
    out.push(...q);
  }
  s.n = out.length;
  s.proposed = acts.length;
  return {
    out,
    stats: s,
    state: {
      tick: T,
      alloc: out.flatMap((a) => (approved.has(a) ? [approved.get(a)] : [])),
    },
  };
}
