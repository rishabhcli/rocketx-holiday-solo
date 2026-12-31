# RocketX | Holiday Space Race

RocketX lands seed factories on near-Earth asteroids. Each seed mines rock, makes parts and builds more seeds, while the code here flies the carriers, manages the colonies and repairs what breaks.

It climbed from fourth to first on the [public leaderboard](https://space-race.durableintel.com/v1/leaderboard) with its first two colonies, then expanded to eight more asteroids.

By [Rishabh Bansal](https://github.com/rishabhcli), with AI coding agents.

## Run the replay

From the repository root, with Node.js 22.4 or newer:

```sh
node replay.mjs
node --test test/*.test.mjs
```

No packages, login or network connection required. The replay runs the flight, colony, foundry, freight and launch-window planners on synthetic telemetry. The last eight lines are [actual public scores](examples/standings.json) from the all-time NEV board, rounded to the nearest simulated dollar.

## What changed after the first launch

The first carrier made it out of orbit with zero payload. Its transfer command left out the kit ID. The replacement carried the seed, and the second colony's [flight plan](agent/flight.mjs) checks for the right kit in orbit before departure. It also waits for the carrier to land before deploying the seed and recycling the carrier.

A seed can mine and build copies of itself, but one assembly was only adding about one unit per tick. The [colony manager](agent/policy.mjs) starts more assemblies in parallel. It budgets 17.6 tonnes of structural parts and 2.8 tonnes of avionics per [daughter assembly](agent/blueprint.mjs). Each asteroid draws from its own inventory. In the replay, 36 tonnes of parts and 6 tonnes of avionics fund two builds.

Once a colony reaches 3,000 units, four consecutive readings with at least 80% of assemblies starved and less than 5 tonnes of metal trigger a change. The manager keeps up to 60 C2 assemblies replicating. The rest refine rare earths or make avionics. When rare earths run short, those machines mine platinum-group metals. If the inventory stops rising and most equipment reports depletion or standby, the manager binds the idle program to reduce wear.

## Fault recovery on December 23

Net worth fell from about $15.0B to about $7.2B while the two mined-out colonies sat idle. 1,473 of 1,479 seed assemblies had an open drill-glaze or fuel-cell stack fault. The idle program kept them powered down but never cleared a fault, so each one kept losing health, and the board appraises equipment by health.

The [fault-clearing program](flight/seed_fix_v1.py) stays off while a seed is healthy. When a fault opens it reverses the drill with a 35 kW bakeout for glaze, opens the purge valve with a 50 kW bakeout for a fouled stack, and sweeps dust off the panels. Open faults dropped from 1,473 to 25 in about 60 ticks, then to zero.

Repairs use structural parts, and neither asteroid had metal left to make them. The [repair planner](agent/recovery.mjs) scraps the healthiest seeds first, turns the scrap metal into parts and repairs everything else. It scrapped 496 assemblies at the first asteroid and 250 at the second. At tick 126,826 net worth was back to $9.69B, still first.

## New colonies

A telescope built on the second asteroid ran 48 survey sweeps and found 96 new near-Earth asteroids. The [transfer planner](agent/lambert.mjs) solves Lambert's problem from a low Earth parking orbit. On two departures the server had already flown, its numbers were within 6 m/s. The [target picker](agent/expand.mjs) ranks bodies by earliest arrival under 5.5 km/s. The carrier has flown 5.95 km/s with one seed kit aboard, so that cap leaves some margin.

Two seeds landed on a metal-rich asteroid of 0.96M tonnes at tick 127,259. That colony went from 2 to 5 units in its first 90 ticks. A third seed landed on a 3.45M-tonne carbonaceous asteroid with water ice. One more carrier is on its way to a 2.27M-tonne metal-rich body, and five launches toward bodies of 4.6M to 5.3M tonnes are scheduled. New seeds run the [growth program](flight/seed_grow_v1.py), which adds the same fault handling to the replication duty cycle.

Moving stockpiles to an orbital market by catapult did not work. The simulator has no mass-driver corridor from an asteroid to any orbit, and it rejected every destination.

`node tools/standings.mjs` adds the latest public score to [examples/standings.json](examples/standings.json). It reads the public board only.

## Thermal duty control

The first growth program cut duty to 55% whenever a seed passed 350 K. The seeds on the metal-rich asteroid sat at 354 to 358 K, so they spent their first 200 ticks at 55% output. The simulator only melts avionics at 395 K.

The [third version](flight/seed_grow_v3.py) holds the bus near 360 K with an integral controller on duty cycle. A seed running cooler than 350 K is allowed up to 125% duty, which wears parts faster. Hard limits sit at 372, 378 and 384 K.

After the switch the metal-rich seed ran between 0.68 and 1.0 duty at 352 to 364 K. The seed on the carbonaceous asteroid ran at 1.25 duty and 330 to 343 K and grew from 9 units to 33 in 116 ticks. Some of that is ordinary compounding, since a bigger colony mines faster. A third new colony landed on a 2.27M-tonne metal-rich asteroid at tick 127,615 and a fourth carrier left orbit at tick 127,647 for a 5.3M-tonne stony one.

## Overheating at the new colonies

The new colonies took net worth to $46.4B at tick 129,901. After that, many seeds running the third version passed 395 K, which wrecks a seed for good. By tick 134,003 there were 239 wrecked assemblies and net worth was $32.5B, still first.

Two things went wrong. The third version cut the work rate when a seed ran hot but never switched the seed off, and the colony manager stopped retrying the shutdown on asteroids that had leftover metal or parts. Every surviving seed at those colonies has since been shut down, and net worth held at $32.5B over the next 30 ticks. The third version is retired.

## December 24: two landings brought RocketX back to first

RocketX was third at $173.96B on tick 161,290. By tick 161,317 it led the [all-time board](examples/standings.json) at $291.66B. Two new colonies were running by then. The factories [refine rare earths](flight/rxb_refine.py) and [make parts and avionics](flight/rxb_alloy.py). When metals run low, stony sites [smelt regolith](flight/rxb_smelt.py) and metallic sites [balance regolith with rare earths](flight/rxb_alloy_endm.py).

Three flights failed. The first descent program divided by zero with empty tanks. [Version 4](flight/nea_descent_v4.py) checks fuel and thrust before braking. Two later flights ran out of time at 2,400 seconds. The test stand gave both destinations the same initial sideways speed as a successful landing, but the flight recordings showed higher speeds on both failed approaches.

The [expedition planner](agent/expedition.mjs) holds a missing wing after launch so a lost signal does not start a second build. It also lets a lone fabricator make its first copy. The old 98% production cap rounded one available fabricator down to zero.

## December 25: foundry and freight

The [foundry planner](agent/foundry.mjs) uses the ore left at a site and the stock already on hand to choose what to smelt, refine, fabricate or store. It gives the next drill to the ore with the fewest ticks of supply. The [batch budget](agent/budget.mjs) keeps a proposed build or expansion from spending parts and avionics already committed to another order, including orders one tick behind the telemetry.

The [freight estimates](agent/freight.mjs) cover return burn, fuel and cargo size. The simulator programs include [ice processing](flight/rx_xfuel.py), [storage relief](flight/rx_purge3.py), [pulsed asteroid descent](flight/nea_descent_v6.py) and [Earth re-entry](flight/ret_entry_d20.py). [Updated belt programs](flight/rxb_alloy2.py) and a [thermal controller for orbital production](flight/rx_zg1.py) are included as simulator source. The offline replay demonstrates the calculations; it doesn't fly the return legs or predict the score.

At tick 173,901, RocketX was #2 on the [all-time board](examples/standings.json) at $13.79T in simulated net worth. This is a leaderboard snapshot, not a final result.

The public update contains the portable planners and simulator programs. The live single-writer loop, freight routing and pricing, company-specific flight plans and telemetry stay out of this checkout while the event is running. Run the controller checks with Python 3:

```sh
python3 -B -m unittest discover -s test -p '*_test.py'
```

## December 26: keeping what was built

RocketX went back to first on December 25, around tick 175,600. At tick 190,818 it was #1 at $22.14T in simulated net worth. The event is still running.

Most of this update looks after equipment that already exists.

- A flight landing on bare ground takes about 7% of the health off everything around it. The [pad planner](agent/pads.mjs) asks for a landing pad up to 24 ticks before an arrival, and the [batch budget](agent/budget.mjs) can hold the last free assembly slots for it.
- The [repair queue](agent/repairs.mjs) spends parts where they restore the most value. The [ore planner](agent/foundry.mjs) now weighs repairs against new blocks for the same parts.
- Finished blocks freeze when the machines that shared their solar panels are recycled. The [heat budget](agent/warmth.mjs) refuses that scrap order and sizes panels for the far end of the orbit.
- Hydrogen boils off at 0.5 to 1.1% a tick in open storage. The [hydrogen check](agent/hydrogen.mjs) stops the fuel plant once the parked ships are covered.
- A storage block wears while it is switched on. The [storage planner](agent/doors.mjs) opens only the room the current work needs.

For trips to Earth, the [window planner](agent/windows.mjs) uses a faster Lambert solver and picks departures for a whole queue of ships. Its velocities match the reference solver to within 1 mm/s in the tests.

There are 17 new simulator programs. They cover [re-entry with a computed landing burn](flight/ret_entry_v4.py), a [two-pulse asteroid descent](flight/nea_descent_v7.py), Moon [landing](flight/luna_descent_v1.py) and [launch](flight/luna_ascent_v1.py), ice mining, venting, and parked blocks that stay off when their battery is empty. Five landers have set down on the Moon and two were lost on the way. The Moon launch program has not flown in the game yet.

## December 27: rocks behind the Sun

At tick 209,946 RocketX was #1 at $24.16T in simulated net worth. The event is still running.

When an asteroid passes behind the Sun it sends no telemetry and takes no commands. The storage controller read that as "nothing here" and forgot which blocks it had closed. When the rock came back, its storage stayed shut and its machines stopped with full stores. The [blackout notes](agent/blackout.mjs) now keep an entry until the rock is visible and the block really is gone. They also find closed blocks that an earlier version lost track of.

- Two new blocks froze on one rock because its batteries were already empty when they were built. The [battery guard](agent/batteries.mjs) holds new blocks until the rock is back above 25% charge.
- Launch rocks were saving parts for every hull until the end of the race, so nothing there got repaired. The [repair planner](agent/repairs.mjs) now saves enough for the next few fleets and counts on the metal still in the ground for the rest.
- A [low-power program](flight/rx_dark4.py) keeps the coolant loops folded whenever a parked block is below 270 K. On the worst rock, heating fell from 606 MW to 7 MW.
- That program has no cooler, and it was also being put on a store full of liquid hydrogen, which then lost about 0.5% a tick before a launch. The [hydrogen planner](agent/hydrogen.mjs) now leaves a cooled store on its [cooled program](flight/rx_cold2.py) while it holds fuel.
- Ice sites were venting oxygen that their stored hydrogen needed. The [new ice programs](flight/rx_ice3.py) keep 6.6 tonnes of oxygen for each tonne of hydrogen.
- One freighter reached Earth with empty tanks and was lost. It had been given a cargo-shuttle program whose cooler was too weak for the trip. Freighters now fly a [transit program](flight/rx_ret11.py) that puts almost all of its solar power into the cooler.

[Re-entry version 5](flight/ret_entry_v5.py) steps the landing burn forward in time before lighting the engines, so it can start as late as the fuel allows.

## December 28: planners that get in each other's way

Several planners write into the same batch and draw on the same stock. Three bugs came from that. The [order checks](agent/orders.mjs) cover the first two.

- A fleet had cargo and fuel but no ships. The planner that rests workshops during fuel storing kept removing the order that was meant to wake the workshop. After the fix the fleet left five ticks later.
- A rock without a powered workshop kept asking for solar panels. The server would have refused the order, so it was dropped, but only after it had taken a free slot every third tick. It is now dropped first and tried again after 30 ticks.
- A delivery of parts and avionics for ships was spent on new storage soon after it landed, so one rock had cargo and nothing to carry it. The [reserves](agent/reserves.mjs) now set aside each planned fleet's share first. A store that is about to overflow can still use it.

A second freighter was lost on landing because it had no fuel left. It had started close to the Sun, where the ship runs warm, and the transit program turned the hydrogen cooler down to protect the electronics. The hydrogen for the landing boiled off on the way. The [new transit program](flight/rx_ret12.py) keeps the cooler running once tank pressure climbs and backs off only above 342 K. It passed the offline tests, but no ship has flown it from that close to the Sun yet.

Two launches went wrong over fuel. The [hydrogen planner](agent/hydrogen.mjs) has a fix for each.

- One fleet missed its window because the planner used the full speed of the fuel plant. The rock had little ice in store, so the plant could go no faster than the drill, and fuelling started too late.
- Another fleet left with 112,000 of a possible 172,000 tonnes while the plant was still filling it. It now waits if the last ice can cover at least half of what is missing and the window is still open.

## December 29: the last workshop and a late order

A recycling limit was set too high and three workshops were scrapped. At one of them, shuttles were waiting for a landing pad that only a workshop can build. It had to be rebuilt before they could leave. The [recycling rules](agent/recycle.mjs) now keep the last workshop on a rock while a ship is there or on its way.

The same file finds ships that no mission has named for 8,000 ticks. Five of them had been holding assembly slots.

A third freighter burned up on entry because its launch order arrived one tick late. On that route a single tick adds about 0.2 km/s of entry speed, which was more than the heatshield could take. The [window planner](agent/windows.mjs) now accepts a departure only if it stays under the speed cap when it leaves up to two ticks late.

Fleets that ran short of fuel used to be scrapped once their window closed. The [hydrogen planner](agent/hydrogen.mjs) now sends them with whatever load their fuel can carry, unless another window is close or the plant can still fill them. The first one left with 69,000 tonnes of cargo and 80,000 tonnes of oxygen it could not burn, so oxygen is now loaded in step with the hydrogen aboard.

One of those light fleets then crashed on landing. Its engines were too strong for its weight, so it could not slow down gently and bounced. The [freight estimates](agent/freight.mjs) now give the least cargo a ship needs to land, and anything lighter stays home.

A restart also cost a landing pad. The list of pads to keep was only in memory, so the pad was recycled and the next ship came down on bare ground. The [pad planner](agent/pads.mjs) now works that list out from the current state every time.

## December 30: eleven landings on bare ground

Eleven shuttles landed on one rock without a pad. They destroyed about $46B of blocks, and seven of the shuttles were lost too. The only builder there was a rig worn down to 25% health, which was too weak to lay a pad, and a spare rig lay next to it still packed.

The [pad planner](agent/pads.mjs) no longer counts on a worn rig. It has the rig repair itself first, or sets up a packed one. It also asks for a pad earlier when a rock is about to go behind the Sun, where it takes no orders.

## December 31: a workshop that ate its own landing pad

Two fleets came down on bare ground at the same rock and wore about $20.7B off its blocks. Its workshop had just been expanded, which left 13 tonnes of parts. A landing pad takes about 23.

The [batch budget](agent/budget.mjs) now holds back a pad's materials wherever ships are on their way and no pad is standing or packed. Rocks that still come up short get a [lighter pad](agent/pads.mjs), which needs about half the parts.

## When a process fails

The [supervisor](agent/supervisor.mjs) checks the recorder and the mission loop every 15 seconds. It restarts one that has exited with an error or stopped updating its status file, waits three minutes between repeat attempts and gives up after six starts in an hour. A lock file is cleared only when the process that wrote it is gone.

It will not restart the mission loop while a sent batch has no recorded result, because the loop could order the same builds twice. Compare that batch with the stream receipts first. The live run does the same job with a `launchd` check every minute, so it also comes back after a reboot. That happened on December 27: the machine restarted, and the recorder and mission loop were running again about 80 ticks (seven minutes) later without a manual start.

```sh
node agent/supervisor.mjs                    # recorder only
RX_WRITE=enable node agent/supervisor.mjs    # recorder and mission loop
```

## Code that runs during a mission

- [Flight and site programs](flight/) run inside the Space Race simulator. Its VM supplies math functions such as `clamp` and `atan2`. The descent controller brakes and sets the grapple below 40 metres. The site controller cuts duty as temperature rises and can switch coolant loops.
- [The recorder](agent/recorder.mjs) writes packets to `private/packets.ndjson` and checkpoints the stream epoch and sequence. On reconnect it requests the backlog over REST before reopening the socket. It drops duplicates and logs gaps, including packets the server has already evicted.
- [The operator](agent/operator.mjs) checks repairs and optional market orders. The buy policy reserves $20M in game cash and caps escrow at $4M by default.
- [The fault-clearing and growth programs](flight/) handle drill glaze, stack fouling and panel dust on every seed. [The repair planner](agent/recovery.mjs), [transfer planner](agent/lambert.mjs) and [target picker](agent/expand.mjs) are pure functions covered by `test/recovery.test.mjs`.
- [The mission loop](agent/mission.mjs) runs the growth and depletion policies. [The client](agent/lib.mjs) records each batch locally before sending it with an idempotency key. An HTTP success only confirms submission. Check the stream's `action_receipt` packets for each outcome.

## Connecting your own simulator company

The public version separates the planning code from the network loop. It leaves out private logs, game IDs and credentials. The flight builders return action lists only. They expect an existing launcher, registered ascent and coast programs, and a packed seed kit. The ascent program comes from an earlier RocketX build and is not included here. This repository includes the asteroid descent and mining controllers. The mission loop starts with deployed assemblies labeled `RX Seed` on asteroid nodes.

1. Set `SPACERACE_API_TOKEN`, `RX_COMPANY_ID` and `RX_COMPANY_NAME` in your local shell. Use a separate checkout per company. The client checks the company identity before opening a session.
2. Use `node agent/recorder.mjs` for local telemetry. Set `RX_BLUEPRINT`, `RX_SITE` and `RX_IDLE` to your registered C2 blueprint and active and idle site program IDs. Run `node agent/mission.mjs preview` to inspect one decision without sending actions.
3. Only `RX_WRITE=enable node agent/mission.mjs run` starts the colony writer. The optional `RX_WRITE=enable node agent/operator.mjs` starts maintenance and reads any order list from `private/operator.orders.json`. Both affect the simulator. Run one instance of each at most. `RX_MAX_HOURS` limits runtime.

If the writer stops with an unresolved claim, compare its local record to the stream receipts before doing anything else. A lock file can survive an interrupted process. Confirm the process has exited before clearing its lock. The replay never invokes these workers.
