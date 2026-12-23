// Synthetic inventory and sensor data. No recorded company packets.
export const config = {
  blueprint: "demo-seed",
  site: "demo-site",
  idle: "demo-idle",
  descent: "demo-descent",
  ascent: "demo-ascent",
  carrierBlueprint: "demo-carrier",
  coast: "demo-coast",
};
export const node = "ast_demo";
export function colony(tick = 1, count = 64) {
  const assemblies = Array.from({ length: count }, (_, i) => ({
    id: `unit-${i}`,
    node_id: node,
    label: `RX Seed C2-${i + 1}`,
    unit_count: 50,
    hardware: { bus_temp_k: 315 },
    policy: { von_neumann_mode: true, von_neumann_target_units: 10000 },
    last_output_note: "starved",
  }));
  return {
    tick,
    assemblies,
    inventories: {
      [node]: {
        structural_parts: 36,
        avionics: 6,
        metals: 0,
        rare_earths: 0,
        pgms: 100,
      },
    },
  };
}
export const kit = {
  label: "RX Seed C2 Kit B",
  node_id: "leo_equatorial",
  id: "demo-kit",
};
export const orbit = {
  assemblies: [
    {
      label: "RX Carrier 4",
      id: "cargo",
      node_id: "leo_equatorial",
      fuel_lox_t: 80,
      fuel_lh2_t: 10,
    },
    {
      label: "RX Tanker 9",
      id: "tanker",
      node_id: "leo_equatorial",
      fuel_lox_t: 70,
      fuel_lh2_t: 10,
    },
  ],
};
