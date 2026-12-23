# RocketX | Holiday Space Race solo mission

Sole participant and contributor: [Rishabh Bansal (@rishabhcli)](https://github.com/rishabhcli).

I built and ran this asteroid mining system solo, with AI coding agents. No other person contributed to the work in this repository.

RocketX climbed from fourth to first on the [public leaderboard](https://space-race.durableintel.com/v1/leaderboard) as the two colonies started manufacturing equipment on the asteroids.

## Run the replay

From the repository root, with Node.js 22.4 or newer:

```sh
node replay.mjs
node --test test/*.test.mjs
```

No packages, login or network connection required. The replay runs the flight and colony policies on [synthetic telemetry](examples/fixture.mjs). The last five lines are [actual public scores](examples/standings.json) from the all-time NEV board, rounded to the nearest simulated dollar. At tick 121,397, RocketX ranked first at $14,998,375,124. That's a snapshot during play.

## What changed after the first launch

The first carrier made it out of orbit with zero payload. Its transfer command left out the kit ID. The replacement carried the seed, and the second colony's [flight plan](agent/flight.mjs) checks for the right kit in orbit before departure. It also waits for the carrier to land before deploying the seed and recycling the carrier.

A seed can mine and build copies of itself, but one assembly was only adding about one unit per tick. The [colony manager](agent/policy.mjs) starts more assemblies in parallel. It budgets 17.6 tonnes of structural parts and 2.8 tonnes of avionics per [daughter assembly](agent/blueprint.mjs). Each asteroid draws from its own inventory. In the replay, 36 tonnes of parts and 6 tonnes of avionics fund two builds.

Once a colony reaches 3,000 units, four consecutive readings with at least 80% of assemblies starved and less than 5 tonnes of metal trigger a change. The manager keeps up to 60 C2 assemblies replicating. The rest refine rare earths or make avionics. When rare earths run short, those machines mine platinum-group metals. If the inventory stops rising and most equipment reports depletion or standby, the manager binds the idle program to reduce wear.

## Code that runs during a mission

- [Flight and site programs](flight/) run inside the Space Race simulator. Its VM supplies math functions such as `clamp` and `atan2`. The descent controller brakes and sets the grapple below 40 metres. The site controller cuts duty as temperature rises and can switch coolant loops.
- [The recorder](agent/recorder.mjs) writes packets to `private/packets.ndjson` and checkpoints the stream epoch and sequence. On reconnect it requests the backlog over REST before reopening the socket. It drops duplicates and logs gaps, including packets the server has already evicted.
- [The operator](agent/operator.mjs) checks repairs and optional market orders. The buy policy reserves $20M in game cash and caps escrow at $4M by default.
- [The mission loop](agent/mission.mjs) runs the growth and depletion policies. [The client](agent/lib.mjs) records each batch locally before sending it with an idempotency key. An HTTP success only confirms submission. Check the stream's `action_receipt` packets for each outcome.

## Connecting your own simulator company

The public version separates the planning code from the network loop. It leaves out private logs, game IDs and credentials. The flight builders return action lists only. They expect an existing launcher, registered ascent and coast programs, and a packed seed kit. This repository includes the asteroid descent and mining controllers. The mission loop starts with deployed assemblies labeled `RX Seed` on asteroid nodes.

1. Set `SPACERACE_API_TOKEN`, `RX_COMPANY_ID` and `RX_COMPANY_NAME` in your local shell. Use a separate checkout per company. The client checks the company identity before opening a session.
2. Use `node agent/recorder.mjs` for local telemetry. Set `RX_BLUEPRINT`, `RX_SITE` and `RX_IDLE` to your registered C2 blueprint and active and idle site program IDs. Run `node agent/mission.mjs preview` to inspect one decision without sending actions.
3. Only `RX_WRITE=enable node agent/mission.mjs run` starts the colony writer. The optional `RX_WRITE=enable node agent/operator.mjs` starts maintenance and reads any order list from `private/operator.orders.json`. Both affect the simulator. Run one instance of each at most. `RX_MAX_HOURS` limits runtime.

If the writer stops with an unresolved claim, compare its local record to the stream receipts before doing anything else. A lock file can survive an interrupted process. Confirm the process has exited before clearing its lock. The replay never invokes these workers.
