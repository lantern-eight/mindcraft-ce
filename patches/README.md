# Minecraft movement patches

Movement dependencies are pinned in `package-lock.json`. `npm ci` applies these
patches automatically and fails if a patch no longer applies. After upgrading a
patched package, compare its upstream source before rebasing or removing the patch.

## Pathfinder 2.4.5

`package.json` pins this fork's own pathfinder, `lantern-eight/mineflayer-pathfinder` at tag `v2.4.5-int.13`:
PrismarineJS's `master`, which is past the 2.4.5 release and still carries its number, with this fork's walking
fixes on top. Its `FORK.md` lists each fix and its pull request upstream.

Mindcraft-CE patches the 2.4.5 release. `master` already has some of what its patch does (a `goto` that
rejects when there is no path, gate and door nodes kept on the floor, no slantwise step past a solid corner,
the `isEnd` fix), so those parts are not in the patch here. The patch here ports the rest onto the pin:

- A stop that can't reach the next node is forced after a second, and ends the dig or placement under way. A
  stop asked for while nothing is moving leaves the keys alone.
- A shut door or fence gate is passed only by the straight step into it, which clicks it open. Every door, gate
  and trapdoor a hand opens counts, found by name: the list it was taken from left out cherry, pale oak,
  mangrove, bamboo, crimson, warped and copper ones, the spruce trapdoor, and Bedrock's oak `trapdoor`,
  `fence_gate` and `wooden_door`. Whether one stands open is read from Java's `open` or Bedrock's `open_bit`.
- A weight from `exclusionAreasBreak` under 100 is added to the cost of the move that breaks the block, as the
  step and place weights are; 100 or more still keeps the block from being broken.
- Composters, cauldrons and hoppers are a floor the bot sinks into a little. A step on to one costs `hollowCost`
  (10) more, and digging one costs that on top of the dig, so a path goes round a single one and over a row of
  them.
- Bridges and pillars are built with dirt and cobblestone (`scafoldingBlocks`). `scaffoldWithBuildingBlocks`
  adds a longer list of common building blocks, never sand or gravel. It is off by default, so planks, logs and
  glass the bot carries for something else are not used up. Blocks in `bot.reserved_blocks` (what the bot is
  collecting) are never used.
- A closed trapdoor two blocks over a ladder or vine is opened with a click and climbed through, when the cell
  above it is free. Any other move through a closed trapdoor digs it, and one lying closed on the floor is
  stepped on, not opened. The walk up through a hatch goes by the top of the ladder under it: on Bedrock an open
  hatch is not climbed, and the bot jumps out from there.
- No dig or placement starts while a placement of a dropped path is still unanswered by the server.
- A move that lands on farmland from above, or at the end of a running jump at the level it left, costs
  `trampleCost` (60) more and is marked `trampling`; with `neverTrample` it is no move at all. Read through
  `getBlock`, so fair play's legs answer from what the bot believes. A jump up onto farmland, a step into water
  standing on it and a climb down onto it are no landing.
- `bot.pathfinder.holdUntil`, a time from `performance.now()`: until then the walk leaves the keys and the look
  alone, and the wait isn't counted against the step. Mindcraft-CE's reflexes set it while an arrow or a
  fireball comes at the bot. `bot.pathfinder.workAhead(steps = 6)` says whether the next steps dig or place.
- A block on the path that is air, water or lava by the time the bot gets to it is passed by, and the steps
  after it are moved to the spots to stand on, as a finished dig moves them.
- On Bedrock a stop leaves the bot the speed it has (see Prismarine-physics below). This one is this fork's own.
- A block that holds the bot up by its edge, with a drop beside it, is dug from the middle of it. This one is this fork's own too.
- A route handed over while the bot is on its way begins at the step nearest to it, but never past a step up it has yet to
  take, nor past the block a jump leaves from. This one is this fork's own too.
- A swimming bot treads water while it digs, with its head out where it can reach the block from there. Where it can't,
  it sinks to the bottom if that is near enough to dig from, and keeps its depth if it isn't. In water it can stand in with
  its head out, it stands, five times as fast. This one is this fork's own too.

Where the two differ by design: the pin digs on through sand and gravel and digs again what falls in, where
Mindcraft-CE's copy waits for the falling block to land; the pin keeps its path through any block change that
no step of it uses; and a node counts as reached within 0.35 of the middle
of its block, where Mindcraft-CE's copy asks a walking bot for 0.175. The pin climbs ladders and vines only.

## Collectblock 1.6.0

The patch adds `bot.collectBlock.landFirst(block)`, which gets the bot on to the
ground, or afloat with its head out of the water, before a dig. How long a dig
takes is fixed when it starts: five times as long off the ground, and five times
again with the head under water. Collecting and `breakBlockAt` call it before
they dig (`timedDig` in `src/agent/library/mining.js`).

Nothing else in the plugin is changed. Collecting goes through
`src/agent/library/mining.js`, not the plugin's `collect()`, and the agent calls
the released `cancelTask()` when an action is interrupted.

## Mineflayer 4.39.0

The former 4.37.1 placement-timeout patch has been removed. The current upstream
implementation detects rejected placement and waits for server responses. A
500 ms timeout and speculative block state would undermine that confirmation.

The 4.39.0 crafting patch confirms modern crafting clicks with authoritative
window snapshots instead of waiting for a result-slot change that the server
may not send. Inventory-grid crafts also confirm the final put-away click,
just as crafting-table crafts do. Original errors retain their stack traces.

The wait for a window to open is `bot.windowOpenTimeout` (4 seconds, from 20) and
`bot.cancelWindowOpen()` ends it at once: a server that won't open a window says
nothing, and the action that asked for it couldn't be stopped while it waited.
Withdrawing from a container is allowed with no empty slot while a stack of the
same item has room.

Fishing exposes a cancellation method that retracts the rod and settles the
pending fishing promise. Call `bot.stopFishing()` before another action takes
ownership of the bot.

Digging waits for the server's block update after sending finish-digging. It no
longer writes speculative air locally, which could resolve collection before the
server broke the block. A missing confirmation rejects after five seconds;
interruption removes the block listener and settles the pending dig.

`package.json` pins this fork's own mineflayer (`lantern-eight/mineflayer`), which
already does two things Mindcraft-CE's patch does, so they are not in the patch here:
each window keeps its own state id, and a dig also ends when its block turns to water. It
also imports `onceWithCleanup` in `inventory.js` itself, which the patch does in Mindcraft-CE's.
A third is left out because the Prismarine-block patch below covers it: a block whose
material is `incorrect_for_wooden_tool` is dug at its tool's speed.

On Bedrock Edition the bot's own step for the tick it stands up on is told so (`standsUp`), for the rule
Prismarine-physics has for it below. This one is this fork's own.

On Bedrock a dig is slowed by water only with the bot's eyes under it, as on Java. This one is this fork's own too.

## Prismarine-block 1.23.0

Modern block materials can describe tool-tier restrictions such as
`incorrect_for_wooden_tool` instead of mining-speed categories. When a block's
explicit harvest-tool list identifies a matching tool family, resolve its speed
through that family's `mineable/*` table. Keep harvest-tier checks and ineffective
tool speeds unchanged. With the installed 1.21.11 data this changes diamond-pick
obsidian from 75 seconds to 9.4 seconds and iron ore from 4.55 seconds to 0.6.
Enchantments, water and airborne penalties still apply.

## Prismarine-physics 1.11.1

Vanilla lets a player climb cave vines, twisting vines and weeping vines as well as ladders and
ordinary vines. Prismarine-physics only listed `vine`; the patch adds the cave and nether vine block
ids to `isOnLadder` so the bot can climb them (the pathfinder still plans climbs on ladders and vines
only). `package.json` overrides the package with this fork's own, `lantern-eight/prismarine-physics` at
tag `v1.11.1-int.6`, and `patches/apply.js` applies the patch with the others.

The climb up an open trapdoor over a ladder, on newer Java versions, used to be patched here too. It is a fix to
the library, so it now lives in the fork (its `FORK.md`).

The rest is this fork's own, and for Bedrock Edition only. A Bedrock server moves the player itself, from the keys the
bot says it holds, and says nothing until the two are half a block apart: a bot that took itself to stand at the rim of a
cliff could be over it there, and fell. With the server set to allow no difference
(`player-position-acceptance-threshold`), it put right about a hundred steps in a minute and a half of walking and sneaking.
These are the rules it goes by, and with them it puts right about ten:

- Two movement keys held push as hard as one.
- A slide gets slower and slower and is never cut short. So the pathfinder's stop, which takes a Java bot's speed from it,
  leaves a Bedrock bot its slide.
- The tick a player stands up on goes at sneaking speed, with no edge holding it, and a sprint starts on the next.
- A sprint that starts on the tick after the player moved by less than a ten-thousandth of a block starts a tick late, and a
  jump on that tick goes a third of a block less far. The bot can't know it moved so little. So Mineflayer asks for a sprint
  from a standstill on the tick after the bot sets off, when it always starts, and the step here knows it does.
- A sneaking player goes at sneaking speed with the sprint key held too, keeps 0.025 of a block of its body on the block it
  stands on, and has stopped the way an edge holds it.
- A sprint goes on along a wall for as long as the player goes more along it than into it.

`tests/bedrock/bedrock_steps.test.js` has them all. They belong in the libraries, and leave here once the pins have them.

## PVP 1.3.2

Combat follows the current `physicsTick` event. Its stop handler registers before
requesting a path stop, keeps other plugins' listeners, and only clears the goal
belonging to that attack. A delayed stop timeout cannot cancel a newer movement
command. Stopping or force-stopping also invalidates pending attack requests so
they cannot restart combat after interruption.

## Prismarine-item 1.18.0

Modern enchantment components contain registry IDs and levels inside an
`enchantments` field. The getter normalizes them to the name/level array expected
by Mineflayer and prismarine-block, including stored book enchantments. This
prevents enchanted mining tools from throwing during dig-time calculation and
allows callers to distinguish Silk Touch from Fortune.

`package.json` takes the package from this fork's own, `lantern-eight/prismarine-item` at tag `v1.18.0-int.1`
(Java 26.4's items), and `patches/apply.js` applies the patch with the others.

## Prismarine-viewer 1.33.0

Treat only actual air block names as invisible. A substring check for `air`
also matched every `*_stairs` block, leaving staircases out of screenshots.
The viewer also accepts a `numWorkers` argument, passed through to `WorldRenderer`, so the camera
can use a single meshing worker instead of the default four. The browser view's page
(`src/agent/browser_view/`) is put together from the library's source as it is patched here.

## Protodef 1.19.0

A packet longer than what was read from it is not logged. The log line held the
whole packet in hex and was written for every such packet.

## Applying them

`npm install` and `npm ci` run `patches/apply.js` after installing, which runs patch-package over this folder:
every patch must apply, or the install fails. A patch for an optional dependency left out of the install
(`npm install --omit=optional`, today prismarine-viewer's) is passed over, since there is nothing to patch.
