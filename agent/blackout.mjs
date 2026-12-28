// Rocks behind the Sun. For a while they send no telemetry and take no commands, but everything on them is
// still there. A controller that treats "no reading" as "gone" forgets the blocks it closed and the
// machines it put to sleep, and nobody opens them again once the rock is back.
export function hidden(t) {
  const out = new Set();
  for (const a of Object.values(t.assemblies))
    if (!a.in_transit && a.link_tier === "occluded_blackout")
      out.add(a.node_id);
  return out;
}
// `notes` maps an assembly id to { node, ... }: what this controller changed there. An entry is dropped
// only when its rock can be seen and the assembly really is no longer on it.
export function keepNotes(notes, t) {
  const dark = hidden(t),
    kept = {},
    dropped = [];
  for (const [id, note] of Object.entries(notes)) {
    const a = t.assemblies[id];
    if (dark.has(note.node) || (a && a.node_id === note.node)) kept[id] = note;
    else dropped.push(id);
  }
  return { notes: kept, dropped, dark };
}
// Splits a batch into what can be sent now and what has to wait for the rock to come back.
export function reachable(t, actions) {
  const dark = hidden(t),
    send = [],
    wait = [];
  for (const x of actions) {
    const node = x.node_id || t.assemblies[x.assembly_id]?.node_id;
    (dark.has(node) ? wait : send).push(x);
  }
  return { send, wait };
}
// Finished blocks that are closed although nobody has a note about them. This finds what an earlier
// version forgot, so storage opens again after a restart too.
export function orphans(t, notes, parkedProgram) {
  const dark = hidden(t);
  return Object.values(t.assemblies)
    .filter(
      (a) =>
        !a.in_transit &&
        a.health > 0.05 &&
        !dark.has(a.node_id) &&
        !notes[a.id] &&
        a.policy?.enabled === false &&
        a.site_autonomy_program_id === parkedProgram &&
        (t.blueprints[a.blueprint_id]?.cargo_capacity_t || 0) > 0,
    )
    .map((a) => a.id);
}
