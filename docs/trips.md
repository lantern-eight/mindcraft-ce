# Trips

A player sent somewhere across the map is told where on the map, not at what height: they find the ground when
they get there. And when it matters they are told how to go: keep to the paths and break nobody's wall, tunnel
through the hill, bridge the river. Mindcraft-CE's `!goToCoordinates` needs a height, which the model rarely
knows for a place it hasn't been, and every trip may dig and build its way. The trip commands add both.

## Turning It On or Off

The trip commands are **on by default**. To leave them out, in `settings.js`:

```javascript
"trips": false,
```

They work with fair play on or off, and on both editions.

## The Commands

| Command | What it does |
|---|---|
| `!goToXZ(x, z, way)` | Goes to a place on the map by its x and z alone, and stops on the ground there, whatever its height: anywhere within a block of the column |
| `!goToXYZ(x, y, z, way)` | Goes to the given x, y, z location, as `!goToCoordinates` does |

Both take a **way**, which says how the trip may get there:

| Way | Digs | Places blocks |
|---|---|---|
| `walk` | No | No: no bridges, no pillars, no steps |
| `dig` | Yes | No |
| `build` | No | Yes |
| `any` | Yes | Yes, as `!goToCoordinates` does |

Every walk of the trip plans by its way: the walk to the goal, each leg of a long walk along a
[corridor](corridors.md), and the walks of the [travel guide](world-memory.md) along a way the bot knows. With
[stuck recovery](stuck-recovery.md) on, a trip that may not dig doesn't dig its way out by hand either: it looks
round and backs out, and then says it is stuck and that it was told not to dig.

A trip that falls short of a column says how far it is from it, and, when its way held it back, that a trip that
may dig or build might get there. A trip that stopped by itself (told to stop, or a long walk that
[handed the trip back](corridors.md#handing-the-trip-back)) has said why already, and nothing is added.

## Limits

- A trip on foot only still opens doors and gates, swims, and climbs ladders and vines: those are walking.
- A dig the trip can't make (a block its tools can't harvest) is priced as it is on any walk; the way only
  takes digging away.
- The way lasts for the one trip. A trip the model starts with `!goToCoordinates`, or a skill's own walk, may
  dig and build as before.
- A column under water ends at the bottom or the top of the water, wherever the walk reaches first.

## Code Layout

| File | What it does |
|---|---|
| `src/agent/library/trip_way.js` | The way of the trip in flight, for each bot, and the movements shaped to it. Read by `goToGoal` and by stuck recovery's ladder. A careful trip (no sprinting, no jumps over gaps) has no command word: `walkToCoordinates` sets it for its walk |
| `src/agent/trips/commands.js` | The two commands: reading the way, holding it for the trip, the walk to a column and its words |
| `src/agent/trips/install.js` | Adds the commands when `trips` is on |

It is a module on the agent's list (`src/agent/modules.js`, [framework.md](framework.md)). The edits in
`src/agent/library/skills.js` are listed in [core-hooks.md](core-hooks.md).

## Tests

- `tests/trips/trips_commands.test.js`: each way's movements, the way held for the trip and let go after, the walk to
  a column and what it says, and the commands as the model calls them.
- `tests/recovery/recovery_ladder.test.js`: a trip told not to dig is not dug out by hand.
- Live, on both editions: `tests/live/travel_scenarios.js`, a trip on foot only shut in by stone with a pickaxe
  in the bag (it digs nothing and says it was told not to dig), and a trip to a column on top of a hill (it ends
  on the top, placing nothing).
