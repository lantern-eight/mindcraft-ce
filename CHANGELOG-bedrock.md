# Changelog for the bedrock Branch

What changed in the library pins the `bedrock` branch had of its own, up to 1.54.2-bedrock.1.57.2. From that
release on, `main` and `bedrock` pin the same libraries ([docs/library-forks.md](docs/library-forks.md)), so
everything, the Bedrock Edition code and the pins included, is in [CHANGELOG.md](CHANGELOG.md), which this
branch shares with `main`.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions are the project's own: a version has a
part for each edition, as in `1.0.0-bedrock.1.0.0`, Java Edition's 1.0.0 and Bedrock Edition's 1.0.0. A
release here moves only the Bedrock part (`1.0.0-bedrock.1.0.1`), and the next release of `main` takes a
Bedrock part above it.

## [Unreleased]

## [1.54.2-bedrock.1.57.2] - 2026-12-21

Released with `main`'s 1.54.2-bedrock.1.57.2: `bedrock`'s pins are `main`'s now, the same tags of each library
fork's `integration` branch, which carries the Java and the Bedrock work together.

### Changed

- Bedrock's dig that keeps the pace of the moment (1.54.0) left `patches/mineflayer+4.39.0.patch` for the
  mineflayer fork, where it is the change offered to the adapter as Pix3lPirat3/mineflayer#32. The climb up a
  ladder through an open trapdoor over it left the physics patch the same way, for the prismarine-physics fork.
  The patches left are Mindcraft-CE's, the same on both branches.

## [1.54.0-bedrock.1.57.0] - 2026-12-19

Released with `main`'s 1.54.0-bedrock.1.57.0, which it brings to `bedrock`: these are the patches that came with it.

### Fixed

- Bedrock's dig keeps the pace of the moment (`patches/mineflayer+4.39.0.patch`, on the adapter's
  `lib/bedrock_plugins/digging.js`). It took its speed from the instant it began, so a bot at the bottom of a
  pool that bobbed off it then broke a lid of ice five times slower and drowned under it; the break now builds
  up a tick at a time, at the bot's speed in each.

### Changed

- The pathfinder and physics patches carry `main`'s new changes at the Bedrock pins' line numbers: Mindcraft-CE's
  pathfinder fixes, every door, gate and trapdoor in Bedrock's names (`trapdoor`, `fence_gate`, `wooden_door`,
  and `open_bit` for whether one stands open), and the climb up a ladder through an open trapdoor over it, read
  from Bedrock's `direction` and `facing_direction`.

## [1.52.2-bedrock.1.55.0] - 2026-12-17

Released with `main`'s 1.52.2-bedrock.1.55.0, which it brings to `bedrock`: these are the pins that came with it.

### Changed

- The pinned protocol library (`lantern-eight/bedrock-protocol` `bedrock-combined`, now at `190b867`) is release
  3.62.0 with the HTTP hand-off still merged on top. It speaks Bedrock 1.26.70, so the bot joins a current
  server, 1.26.70 or its 1.26.71 hotfix; with 3.61.0 it spoke 1.26.60, which such a server refuses.

## [1.52.0-bedrock.1.54.0] - 2026-12-15

Released with `main`'s 1.52.0-bedrock.1.54.0, which it brings to `bedrock`: these are the pins that came with it.

### Fixed

- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `27682eb`) drops the chunks
  outside the area the server keeps up to date for the player (`network_chunk_publisher_update`), as the game's
  client does. It kept every chunk it was sent, so a place the bot came back to read as it was left until its
  chunk came again, so what compares what the bot sees over time took a change made while it was away for one it
  saw happen; and a long session held every chunk it had visited (Pix3lPirat3/mineflayer#31).
- The pinned Bedrock pathfinder (`lantern-eight/mineflayer-pathfinder` `bedrock-combined`, now at `3f72b8a`) has
  `main`'s two new pathfinder fixes, made again for Bedrock: a walk digging through stone while its route is
  still being searched keeps digging, and no bridge is placed from a cell with a ladder or a vine
  (PrismarineJS/mineflayer-pathfinder#421, #448).

## [1.50.2-bedrock.1.52.2] - 2026-12-14

Released with `main`'s 1.50.2-bedrock.1.52.2, which it brings to `bedrock`: these are the pins that came with it.

### Fixed

- The pinned physics (`lantern-eight/prismarine-physics` `bedrock-combined`, now at `dc75f1d`): a Bedrock bot
  walks and sprints on the ground at the speeds the server steps a player at, about 4.3 and 5.6 blocks a second,
  as on Java. It walked at 2.75, so the server had the player ahead of the bot and put the bot forward half a
  block or more about once a second, on an edge or a one-block bridge too (Pix3lPirat3/prismarine-physics#2).
- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `8a76e05`) ends a sprint on the
  server when the bot lets go of sprint and walks on, by letting go of forward for that one tick as a player does.
  The server went on sprinting the player while forward was held, and put the walking bot forward half a block
  every seven ticks or so, which could carry it over an edge (Pix3lPirat3/mineflayer#30).

## [1.44.0-bedrock.1.46.0] - 2026-12-10

Released with `main`'s 1.44.0-bedrock.1.46.0, which it brings to `bedrock`: these are the pins that came with it.

### Fixed

- The pinned pathfinder (`lantern-eight/mineflayer-pathfinder` `bedrock-combined`, now at `15ff25e`) has `main`'s
  fix that waits for the bot to land before planning a path again (PrismarineJS/mineflayer-pathfinder#444). A
  bot building a pillar up out of a shaft, whose block the server took too late, ended its walk a block up
  with no path about one run in ten.
- The pinned pathfinder (now at `49aa439`) also has `main`'s fix that stands the bot while it has a goal and no
  route to walk (PrismarineJS/mineflayer-pathfinder#445). A Bedrock bot that had backed to an edge to place a
  block kept the back key held while its route was worked out again, and walked off the edge behind it.
  `patches/mineflayer-pathfinder+2.4.5.patch` is moved to where the fix leaves its lines.

## [1.43.4-bedrock.1.45.4] - 2026-12-08

Released with `main`'s 1.43.4-bedrock.1.45.4, which it brings to `bedrock`: these are the pins that came with it.

### Fixed

- The pinned physics (`lantern-eight/prismarine-physics` `bedrock-combined`, now at `aa9aade`): before it moves,
  a Bedrock player a hair into the side of a block is set back on its face. A bot climbing a ladder sometimes
  stood a hair inside the ladder's plate, walked through it instead of climbing, and wedged against the trunk
  behind it partway up, about one run in 20 to 40 of the turning scenes' ladder.
- The pinned pathfinder (`lantern-eight/mineflayer-pathfinder` `bedrock-combined`, now at `ca1a572`) has the
  fix `main`'s pin has for climbing down a column of vines: the bot walks to the edge and creeps off it, keeping
  near the wall the vines hang on, where about one run in five of the turning scenes' climb down fell past the
  column. Mindcraft-CE's pathfinder patch is redone for its line numbers.

## [1.42.0-bedrock.1.44.0] - 2026-12-07

Released with `main`'s 1.42.0-bedrock.1.44.0, which it brings to `bedrock`: these are the pins that came with it.

### Changed

- The pinned pathfinder (`lantern-eight/mineflayer-pathfinder` `bedrock-combined`, now at `8259fce`) has
  PrismarineJS/mineflayer-pathfinder#384, as `main`'s pin has for Java: seagrass, kelp, bubble columns and
  waterlogged blocks count as water when a route is planned. And the fix `main`'s pin has for a column of
  vines: a bot on top of a vine-hung trunk or cliff climbs down them, where it found no way down. And the
  fix for a search started in the air over a block just placed under the bot
  (PrismarineJS/mineflayer-pathfinder#443): a bot building a pillar up out of a shaft no longer stops partway
  up with no path, as it did in about one run in four. Mindcraft-CE's pathfinder patch is redone for its line
  numbers.
- The pinned physics (`lantern-eight/prismarine-physics` `bedrock-combined`, now at `2aa26b6`) has
  PrismarineJS/prismarine-physics#135 and #173, as `main`'s pin has. On Bedrock, #135 counts block faces that
  touch as touching despite floating-point rounding, so the bot no longer stalls on tight stairs. #173, a bot
  that holds sneak in water sinking, is for Java versions and changes nothing on Bedrock.

## [1.41.0-bedrock.1.43.0] - 2026-12-06

Released with `main`'s 1.41.0-bedrock.1.43.0, which it brings to `bedrock`: these are the pins that came with it.

### Changed

- The pinned pathfinder (`lantern-eight/mineflayer-pathfinder` `bedrock-combined`, now at `8ed3b0c`) has the fixes
  `main`'s pathfinder pin brings for Java in that release, made again on the Bedrock branch: a route search
  looks at its cheapest step first, a bot digs a block in its way from a ladder while holding on to it, digs out
  a block its head is in before anything on its route, climbs out over a broken roof only where the roof is
  ice, sinks to a step that lies under it in water and passes by the steps it has swum up past, and goes to the
  step before a dig first, however near the dig is. Mindcraft-CE's pathfinder patch is redone for its line
  numbers.
- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `0b20d99`) ends a dig that
  was stopped at once, and leaves the dig begun after it alone. A walk that changed its route in the middle of
  a dig had digs that failed one after another, and a bot buried by falling gravel sometimes suffocated before
  it was out. A dig asked for without a look no longer turns the bot to the block first. And a late answer
  from the server that names the hotbar slot the bot has just left no longer has the bot take itself to hold
  that slot's item: a bot that set a block down and took out its pickaxe at once could stop its walk there.
- The pinned physics (`lantern-eight/prismarine-physics` `bedrock-combined`, now at `f94991f`) is built on the
  commit `main` pins, with 26.3 in every list of version features, and a Bedrock bot climbs a ladder or a vine
  by jumping, as a Bedrock player does.

## [1.37.0-bedrock.1.39.0] - 2026-12-04

Released with `main`'s 1.37.0-bedrock.1.39.0, which it brings to `bedrock`: these are the pins that came with it.

### Changed

- The pinned pathfinder (`lantern-eight/mineflayer-pathfinder` `bedrock-combined`, now at `de251fc`) has the fixes
  `main`'s pathfinder pin brings for Java, made again on the Bedrock branch: a bot that digs up into water or
  under ice climbs out over the edge of the hole, a block that falls back into a cell the walk dug is dug again,
  a dug block is planned for again while the search still runs, and a bot that has placed a block from the
  edge of its cell stops backing up to it. Mindcraft-CE's pathfinder patch is redone for its line numbers.
- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `794f616`) sends one input
  for each tick and plays its ticks on from a correction, so a jumping bot and the server agree where it is;
  answers the server's search for a spawn point with ready, so a bot that died twice in a row can respawn; and
  takes a dig for done when its block turns into water, as ice over water does.

## [1.21.0-bedrock.1.23.0] - 2026-11-26

Released with `main`'s 1.21.0-bedrock.1.23.0, which it brings to `bedrock`: this is the pin that came with it.

### Changed

- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `ca01169`) fills a blast
  furnace's and a smoker's windows, as it does a furnace's, with the fix offered to its author
  ([Pix3lPirat3/mineflayer#22](https://github.com/Pix3lPirat3/mineflayer/pull/22)). With it, `main`'s
  1.21.0-bedrock.1.23.0 lets a Bedrock bot smelt ores in a blast furnace and food in a smoker.

## [1.17.0-bedrock.1.18.0] - 2026-11-25

Released with `main`'s 1.17.0-bedrock.1.18.0, which it brings to `bedrock`: these are the pins that came with it.

### Changed

- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `843e62f`) has four more
  fixes of this fork's, each offered to its author: putting away into a barrel and fetching from one work, where
  a whole stack moved into or out of a barrel was refused; a bot can throw an item from its main inventory, not
  only from the hotbar, so `!bringItem` can hand over what it just took out of a chest; `recipesFor` hands
  out only recipes the bot holds every ingredient of; and `craft` closes the screen it opened. The bot
  already worked round the last two at the edition seam, so crafting doesn't change. It also has
  PrismarineJS/mineflayer#4103, which `main` pins for Java: each window keeps its own state id.

## [1.9.0-bedrock.1.10.2] - 2026-11-20

The first release of `bedrock`'s pins alone: the Bedrock adapter it pins now has the fix for letting go of keys,
which `main`'s 1.9.0-bedrock.1.10.1 lists among the offers upstream. `main`'s next release takes a Bedrock part
above this one.

### Changed

- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `8c8a368`) lets go of every key
  through `setControlState`, as mineflayer does on Java, with the fix offered to its author
  ([Pix3lPirat3/mineflayer#17](https://github.com/Pix3lPirat3/mineflayer/pull/17)). The bot already let go of its
  keys that way since 1.9.0-bedrock.1.10.0, so nothing changes for a player.

[Unreleased]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.44.0-bedrock.1.46.0...bedrock
[1.9.0-bedrock.1.10.2]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.9.0-bedrock.1.10.1...v1.9.0-bedrock.1.10.2
