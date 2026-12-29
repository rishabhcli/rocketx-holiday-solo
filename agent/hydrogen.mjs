// Hydrogen boils off an open store at 0.5 to 1.1% a tick. A plant that runs ahead of the ships it feeds
// turns ice into nothing, so the plant stops once the rock holds what its parked ships can load.
const num = (o, k) => Number(o?.[k] || 0);
// Hydrogen is one seventh of a full hydrolox tank by mass.
export const tankRoom = (ship, blueprint) =>
  Math.max(
    0,
    (ship.unit_count * (blueprint?.propellant_capacity_t || 0)) / 7 -
      num(ship, "fuel_lh2_t"),
  );
export function overstock(t, node, { goal = 0, slack = 8000 } = {}) {
  const here = Object.values(t.assemblies).filter(
    (a) => a.node_id === node && !a.in_transit && a.health > 0.05,
  );
  const stored = num(t.inventories[node], "lh2");
  const room = here.reduce((s, a) => {
    const b = t.blueprints[a.blueprint_id];
    return /^RX[EW]-/.test(a.label || "") ? s + tankRoom(a, b) : s;
  }, 0);
  const limit = Math.max(goal, room) * 1.1 + slack;
  const stop =
    stored <= limit
      ? []
      : here
          .filter(
            (a) =>
              a.policy?.enabled &&
              a.policy.recipe === "electrolyze_ice" &&
              num(t.blueprints[a.blueprint_id], "process_rate") > 0,
          )
          .map((a) => a.id);
  return { stored, limit, stop };
}
// Ticks to put `need` tonnes into tanks from the plant and the store. Ships are filled just before they
// leave, so this sets the latest tick to start.
export const fillTicks = (need, rate, stored = 0) =>
  rate > 1
    ? Math.max(2, Math.ceil(Math.max(0, need * 1.12 - stored * 0.8) / rate) + 4)
    : Infinity;
// Which program a closed block should run. The low-power programs save heat but have no cooler, so a cooled
// store on one of them loses about 0.5% of its hydrogen a tick. While real fuel lies on the rock the store
// keeps its cooled program, even when the batteries there are low.
export function parkedProgram(
  t,
  assembly,
  { cooled, plain, lowPower, lowBattery = false, coldFrom = 1.5e4 },
) {
  const cooledStore = /^RX Value H24X/.test(
    t.blueprints[assembly.blueprint_id]?.name || "",
  );
  if (cooledStore && num(t.inventories[assembly.node_id], "lh2") > coldFrom)
    return cooled;
  if (lowBattery) return lowPower;
  return cooledStore ? cooled : plain;
}
// Hydrogen a rock can really make, in tonnes a tick. It takes about 9.1 t of ice to make one of hydrogen,
// so with little ice in store the plant is no faster than the drill. `dug` is tonnes of ice a tick and
// `spread` is the number of ticks the ice in store has to last.
const ICE_PER_T = 9.1;
export const fuelRate = (plant, { stored, dug, low = 3e5, spread = 250 }) =>
  stored >= low
    ? plant
    : Math.min(plant, dug / ICE_PER_T + stored / ICE_PER_T / spread);
// A half-full ship on a rock that is nearly out of ice waits while the plant can still add at least half of
// what is missing. `left` is the number of ticks until its window closes.
export const keepFilling = ({ missing, stored, rate, left }) =>
  rate > 0 && left > 10 && stored / ICE_PER_T > missing * 0.5;
// Last call for a ship that is still not full when its window has just closed. If the next window is far off
// and the fuel cannot be made in the ticks left, it leaves now with a lighter load. Waiting longer only
// burns ice to replace what the tanks lose. `next` is the number of ticks to the next window, `sinceClose`
// the ticks since the last one closed, and `grace` how long after that a departure is still worth making.
export const leaveLight = ({
  aboard,
  needed,
  stored = 0,
  rate,
  sinceClose,
  next = Infinity,
  grace = 18,
  soon = 200,
}) =>
  sinceClose > 0 &&
  sinceClose <= grace &&
  next >= soon &&
  aboard < needed * 0.97 &&
  aboard + stored + rate * 0.85 * (grace - sinceClose) < needed * 0.97;
// Oxygen to load beside the hydrogen that is aboard. More than the engines can burn with it is dead weight.
export const oxygenRoom = (hydrogen, oxygen, { mix = 6, spare = 1.05 } = {}) =>
  Math.max(0, hydrogen * mix * spare - oxygen);
