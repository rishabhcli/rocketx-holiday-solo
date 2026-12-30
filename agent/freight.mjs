// Transfer burn and payload estimates for Space Race ships. Delta-v and exhaust
// speed are in km/s; masses are in tonnes. These functions do not schedule flights.
const VE = 4.6405;

export function shipFuel(P, dv) {
  const dry = P.dry + P.load + P.land;
  return Math.min(
    P.cap,
    dry * (Math.exp((dv + 0.04) / P.ve) - 1) * 1.004 + P.land,
  );
}

export const dvOf = (P, ship, per) =>
  P.ve *
    Math.log(
      (ship.dry_mass_t + P.load + per) / (ship.dry_mass_t + P.load + P.land),
    ) -
  0.04;

export const loadPer = (ship, dvk, prop, m) =>
  Math.min(
    ship.cargo_capacity_t,
    prop / (Math.exp((dvk + m) / VE) - 1) - ship.dry_mass_t,
  );

// A ship that is too light for its engines cannot throttle down far enough and bounces on touchdown. This is
// the least cargo in tonnes per ship that keeps full thrust under `most` times its weight on Earth.
// `thrust` is in kN and `landing` is the fuel still aboard at touchdown.
export const leastLoad = (ship, thrust, { most = 4.5, landing = 8 } = {}) =>
  Math.max(0, thrust / (most * 9.807) - ship.dry_mass_t - landing);
