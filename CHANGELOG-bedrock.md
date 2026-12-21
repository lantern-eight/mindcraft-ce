# Changelog for the framework-bedrock Branch

What changed in releases of the `framework-bedrock` branch alone: releases of its library pins, which
`framework` doesn't have. Everything else, the Bedrock Edition code included, is in [CHANGELOG.md](CHANGELOG.md),
which this branch shares with `framework`.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions are the framework line's own (AGENTS.md,
"The Framework Line"): a version has a part for each edition, as in `1.0.0-bedrock.1.0.0`, Java Edition's 1.0.0
and Bedrock Edition's 1.0.0. A release here moves only the Bedrock part (`1.0.0-bedrock.1.0.1`), and the next
release of `framework` takes a Bedrock part above it.

## [Unreleased]

## [1.5.0-bedrock.1.5.0] - 2026-12-21

Released with `framework`'s 1.5.0-bedrock.1.5.0, which it brings to `framework-bedrock`: these are the pins and
patches that came with it, the ones the main line's `bedrock` took with 1.52.2-bedrock.1.55.0 and
1.54.0-bedrock.1.57.0, and one fix of this line's own.

### Fixed

- A block placed while the bot picks up more of the same is placed (`patches/mineflayer+4.39.0.patch`, on
  `lib/plugins/place_block.js`). A Bedrock server takes a click only when the held item sent with it matches its
  own record of the stack, and a bot that dug a dirt pillar down and built it up again clicked while the dug dirt
  was still coming in: the click went with the old count and placed nothing, in 17 of 24 runs of the scene that
  does it. A refusal while the held stack changes is now clicked again, once the stack has settled and the bot's
  body is clear of the cell, twice at most: 24 of 24.
- Bedrock's dig keeps the pace of the moment (`patches/mineflayer+4.39.0.patch`, on the adapter's
  `lib/bedrock_plugins/digging.js`). It took its speed from the instant it began, so a bot at the bottom of a
  pool that bobbed off it then broke a lid of ice five times slower and drowned under it; the break now builds
  up a tick at a time, at the bot's speed in each.

### Changed

- The pinned protocol library (`lantern-eight/bedrock-protocol` `bedrock-combined`, now at `190b867`) is release
  3.62.0 with the HTTP hand-off still merged on top. It speaks Bedrock 1.26.70, so the bot joins a current
  server, 1.26.70 or its 1.26.71 hotfix; with 3.61.0 it spoke 1.26.60, which such a server refuses.
- The pathfinder and physics patches carry this release's changes at the Bedrock pins' line numbers:
  Mindcraft-CE's pathfinder fixes, every door, gate and trapdoor in Bedrock's names (`trapdoor`, `fence_gate`,
  `wooden_door`, and `open_bit` for whether one stands open), and the climb up a ladder through an open trapdoor
  over it, read from Bedrock's `direction` and `facing_direction`.

## [1.3.0-bedrock.1.3.0] - 2026-12-15

Released with `framework`'s 1.3.0-bedrock.1.3.0, which it brings to `framework-bedrock`: these are the pins that
came with it, the ones the main line's `bedrock` took with 1.52.0-bedrock.1.54.0.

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

## [1.1.1-bedrock.1.1.1] - 2026-12-15

Released with `framework`'s 1.1.1-bedrock.1.1.1, which it brings to `framework-bedrock`: these are the pins that
came with it, the movement pins the main line's `bedrock` took with 1.50.2-bedrock.1.52.2.

### Fixed

- The pinned physics (`lantern-eight/prismarine-physics` `bedrock-combined`, now at `dc75f1d`): a Bedrock bot
  walks and sprints on the ground at the speeds the server steps a player at, about 4.3 and 5.6 blocks a second,
  as on Java. It walked at 2.75, so the server had the player ahead of the bot and put the bot forward half a
  block or more about once a second, on an edge or a one-block bridge too (Pix3lPirat3/prismarine-physics#2).
- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `8a76e05`) ends a sprint on the
  server when the bot lets go of sprint and walks on, by letting go of forward for that one tick as a player does.
  The server went on sprinting the player while forward was held, and put the walking bot forward half a block
  every seven ticks or so, which could carry it over an edge (Pix3lPirat3/mineflayer#30).

## [1.0.0-bedrock.1.0.0] - 2026-12-14

The framework line's first release. Its pins are the ones the main line's `bedrock` branch had at
1.50.1-bedrock.1.52.1, the release `framework` starts from, unchanged; what came before them is in that branch's
`CHANGELOG-bedrock.md`.
