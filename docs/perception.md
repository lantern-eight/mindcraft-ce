# Perception

Mineflayer is sent every block of every loaded chunk and every mob the server tracks, walls or no walls.
Perception is the part of this fork that answers **what the bot in this spot has seen and heard**: the
blocks and mobs a straight line from its eyes reaches, the sounds the server sent, and the shape of the land
far off. It is a module of its own, in `src/agent/perception/`, and other modules build on it:

- **[Fair play](fair-play.md)** answers every search, command and skill from it, so the bot knows only what
  a survival player in its place could.
- **[Route planning](route-planning.md)** has the pathfinder plan over what it knows.
- **[World memory](world-memory.md)** records what it has in view, with fair play on or off.
- **[Corridors](corridors.md)** take the far land for their map from it.
- **[Threat reflexes](threat-reflexes.md)** and looking around use its sight tests.

Perception has no setting and nothing to turn on: it does nothing until one of those makes one. It makes no
rule about what the bot may *do* (reach, slash commands, written code); those are fair play's.

## The Rules of Sight

Whoever makes a perception gives it the rules to see under (`rules.js`, `sightRules`):

| Rule | Strict value | Other values |
|---|---|---|
| `sight` | `"rays"`: a straight line from the eye reaches the block | `"open_face"` (any block on screen that touches a cell sight passes through), `"all"` (every loaded block) |
| `players_through_walls` | `"nametag"`: a standing player's name tag shows through walls when on screen | `true`, `false` |
| `fov_degrees` | `70`: a 16:9 screen 70° tall, about 102° across | `30` to `110`, or `360` for all around |
| `sight_distance` | `"server"`: whatever is loaded | a number of blocks |
| `entity_distance` | `64` | blocks |
| `hearing_radius` | `16`; the shots of a ghast and a dragon carry ten times that, a blaze's and a wither's twice | blocks |

`sightRules()` gives the strict ones; `sightRules({ fov_degrees: 360 })` changes one by name. A rule that
doesn't exist, or a value it can't take, is an error when the rules are made.

- **Fair play** gives its policy, which holds these rules among its own. They are the switches of the same
  names in [fair-play.md](fair-play.md), "The Switches".
- **World memory, with fair play off,** records strictly but all round the bot: `fov_degrees: 360`.
- **Corridors, with fair play off,** see every loaded block: `sight: "all"`.

## What It Answers

`createPerception({ bot, rules, memory })` gives one bot's perception. `memory` is optional: world memory's
view of what the bot saw before. Without it the bot knows only what it touches and sees now.

| Call | Answer |
|---|---|
| `blockAt(pos)` | The block the bot knows there: the live one for a cell it touches or sees now, a stand-in from memory for one it saw before, else `null` |
| `believedAt(x, y, z)` | The same for route planning, which also needs "known to be empty" told from "never seen" |
| `findBlocks(options)` | Mineflayer's `findBlocks` options; the known matching blocks, nearest first |
| `entities()` | The mobs and players the bot perceives. One that just slipped out of view stays for 3 seconds, standing where it was last seen |
| `seesCell`, `seesFace`, `seesEntity`, `seesPoint` | What is in view this instant |
| `heard(options)`, `onHeard(listener)` | Recent sounds, as "zombie (north-east, close)": a direction and a rough distance, never coordinates |
| `lastKnown(kind)` | Where mobs of a kind were last seen (within a minute) or heard (half a minute) that are not in view now, the freshest first. For turning to look there: its `told` is what may be passed on, which for a sound is its direction alone |

How sight works (what is see-through, the screen, name tags) is told in
[fair-play.md](fair-play.md), "What the Bot Can Know".

## The Files

| File | What it is |
|---|---|
| `rules.js` | The rules of sight, their strict values, and the check of a changed one |
| `sight.js` | The geometry: can a straight line from the eye reach this block, point or mob, and is a point on the screen? Pure, no mineflayer |
| `solid_line.js` | Whether blocks stand on a straight line, by the boxes they really fill: what stops an arrow, not what stops the eye. Pure |
| `block_scan.js` | A fast read of chunk data, for `perception.js` and world memory's recorder |
| `perception.js` | **The boundary.** The one place that reads raw world data; it returns only what touch, sight, memory and hearing allow |
| `skyline.js` | The far, rough half of sight: for each 16-block piece of land in view, how high its ground stands, whether it is water, and whether trees stand on it |
| `ground.js` | What kind of ground a block is at that scale: ground, water, lava, or nothing a walk reckons with |
| `look_around.js` | Which ways the bot has looked lately, and turning to the ones it hasn't, or to where a mob was last seen or heard |
| `points.js` | The slots other modules ask at: the rules of sight in force, the bot's perception, and what it hears ([framework.md](framework.md#slots)); and the pipeline a look round's answer goes through |

It imports only the [edition seam](edition-seam.md), which tells it how block states are numbered, how a chunk
section lists its blocks and which sounds the server sends, and the framework, for its slots. It imports nothing from fair play, world memory or
any other module of this fork; what the bot remembers is handed to it.

## For Developers

- **Nothing outside this folder reads the raw world to find something.** `tests/fairplay/fairplay_raw_search_lint.test.js`
  fails the build when a search of the raw world appears elsewhere.
- **`block_scan.js` hands out raw cells,** ones the bot may have no way of seeing. `perception.js` calls it,
  and puts every cell through the rules before returning anything. World memory's recorder calls it too, to
  look around, and keeps only the cells perception says are in view.
- **What depends on the edition is asked of the edition seam,** never read from game data, chunks or packets.

Tests are `tests/perception/*.test.js`; `perception_imports.test.js` fails the build when a file here imports
anything but the edition seam and the framework. `node tests/live/fairplay_perception_smoke.js` runs perception alone on
a real server, and `tests/live/fairplay_perception_bench.js` times it for each release.
