// Pure action builders for the second delivery. They never contact the game.
const P = "earth_alcantara",
  C = "RX Carrier 4",
  TK = ["RX Tanker 9", "RX Tanker 10", "RX Tanker 11"];
const asm = (t, l) => Object.values(t.assemblies).find((a) => a.label === l);
export function launch(config) {
  if (!config.ascent || !config.carrierBlueprint)
    throw Error("Missing launcher configuration");
  const b = (c, q) => ({
    kind: "spot_trade",
    node_id: P,
    commodity: c,
    delta_tonnes: q,
  });
  const acts = [
    {
      kind: "build_assembly",
      blueprint_id: config.carrierBlueprint,
      node_id: P,
      label: C,
      insured: true,
    },
    ...TK.map((l) => ({
      kind: "build_assembly",
      blueprint_id: config.carrierBlueprint,
      node_id: P,
      label: l,
    })),
  ];
  for (const v of [C, ...TK])
    acts.push(
      b("lox", 500),
      b("lox", 74),
      b("lch4", 123.3),
      b("lh2", 22.9),
      {
        kind: "refuel_assembly",
        assembly_id: v,
        lox_tonnes: 573.92,
        lch4_tonnes: 123.2,
        lh2_tonnes: 22.88,
      },
      {
        kind: "bind_flight_software",
        assembly_id: v,
        phase: "ascent",
        program_id: config.ascent,
      },
    );
  acts.push({
    kind: "launch_transit",
    assembly_id: C,
    destination_node: "leo_equatorial",
    launch_azimuth_deg: 90,
    weather_override: false,
  });
  for (const v of TK)
    acts.push({
      kind: "launch_transit",
      assembly_id: v,
      destination_node: "leo_equatorial",
      launch_azimuth_deg: 90,
      weather_override: false,
    });

  return acts;
}
export function refuel(t, config) {
  const c = asm(t, C);
  if (!config.coast || !c || c.in_transit || c.node_id !== "leo_equatorial")
    throw Error("Check carrier and coast program");
  let room = 158.5 - (c.fuel_lox_t + c.fuel_lh2_t);
  const acts = [];
  for (const l of TK) {
    const T = asm(t, l);
    if (!T || T.in_transit || T.node_id !== "leo_equatorial") {
      continue;
    }
    const tot = T.fuel_lox_t + T.fuel_lh2_t;
    const f = Math.min(0.985, room / tot);
    if (f <= 0.01) break;
    const lx = +(T.fuel_lox_t * f).toFixed(3),
      lh = +(T.fuel_lh2_t * f).toFixed(3);
    acts.push({
      kind: "transfer_propellant",
      from_assembly_id: T.assembly_id || T.id,
      to_assembly_id: c.assembly_id || c.id,
      lox_tonnes: lx,
      lh2_tonnes: lh,
    });
    room -= lx + lh;
  }
  acts.push(
    ...TK.map((l) => ({
      kind: "bind_site_autonomy",
      assembly_id: l,
      program_id: config.coast,
    })),
    { kind: "bind_site_autonomy", assembly_id: C, program_id: config.coast },
  );

  return acts.filter(
    (a) =>
      a.kind !== "bind_site_autonomy" ||
      (asm(t, a.assembly_id)?.node_id === "leo_equatorial" &&
        !asm(t, a.assembly_id).in_transit),
  );
}
export function depart(t, kit, DEST, tof, config) {
  const c = asm(t, C);
  if (!c || c.in_transit || c.node_id !== "leo_equatorial")
    throw Error("Carrier not in orbit");
  if (
    !kit?.id ||
    kit.node_id !== "leo_equatorial" ||
    kit.label !== "RX Seed C2 Kit B"
  )
    throw Error("No matching kit in orbit");
  if (!Number.isFinite(tof) || tof <= 50 || !DEST || !config.descent)
    throw Error("Check transfer and descent configuration");
  const cid = c.assembly_id || c.id;
  return [
    {
      kind: "bind_flight_software",
      assembly_id: cid,
      phase: "powered_descent",
      program_id: config.descent,
    },
    {
      kind: "launch_transit",
      assembly_id: cid,
      destination_node: DEST,
      tof_hours: +(tof * 8.64).toFixed(2),
      transfer_mode: "lambert",
      kits: [kit.id],
    },
  ];
}
export function arrive(t, kit, DEST, site, LBL = "RX Seed B Prime") {
  const c = asm(t, C);
  if (!c || c.in_transit || c.node_id !== DEST) return [];
  if (
    !kit?.id ||
    kit.node_id !== DEST ||
    kit.label !== "RX Seed C2 Kit B" ||
    !site
  )
    throw Error("Check kit and controller before deployment");
  return [
    { kind: "deploy_kit", kit_id: kit.id, label: LBL },
    { kind: "bind_site_autonomy", assembly_id: LBL, program_id: site },
    {
      kind: "configure_von_neumann",
      assembly_id: LBL,
      enabled: true,
      target_units: 10000,
    },
    { kind: "scrap_assembly", assembly_id: c.assembly_id || c.id },
  ];
}
