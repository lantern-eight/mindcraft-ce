# Offered Upstream

Fixes this fork has made to Mindcraft-CE's code and offered back. Each one is already on `main`, unless its line
says otherwise, so this fork doesn't wait on them. When one is merged upstream, the next merge of Mindcraft-CE's code
brings a change this fork already has, and goes in cleanly. Each pull request says why the fix is needed and how it was tested.

How a fix is made and offered is in [AGENTS.md](../AGENTS.md), "Fixes to Inherited Code".

*As of `3.0.0`, on Mindcraft-CE's `develop` through `8aa43f5b`.* A line is removed once its fix is merged
upstream and this fork is on code that has it. A fix that is declined stays on `main`, and its line says so.

## Mindcraft-CE

Pull requests to [mindcraft-ce/mindcraft-ce](https://github.com/mindcraft-ce/mindcraft-ce), on `develop`, the
branch this fork is built on. Each fix comes from a `fix/...` branch of this repository, cut from `develop`, so
it holds the fix and nothing else. #263 is not a fix: it offers this fork's way of attaching a feature.

#262 to #288 are merged, the last on 2026-12-23 (UTC), and are listed until this fork has merged Mindcraft-CE's code that far. #290 to
#295 are open.

| Pull request | Fix |
|---|---|
| [#264](https://github.com/mindcraft-ce/mindcraft-ce/pull/264) | The pathfinder patch opens every door, trapdoor and fence gate a hand opens, found by name, not only those in the pathfinder's `interactable.json`, which leaves out the newer woods and copper: a bot dug through a cherry or bamboo door instead of clicking it open |
| [#262](https://github.com/mindcraft-ce/mindcraft-ce/pull/262) | An explosion is heard on Java 1.21.2 to 1.21.8, where the packet gives the blast's middle as `x`, `y` and `z` on the packet itself and not as a `center`: the edition seam read `center` alone, so on those versions perception never heard a blast. **Not on `main`:** made on Mindcraft-CE's code first |
| [#263](https://github.com/mindcraft-ce/mindcraft-ce/pull/263) | This fork's framework: the kernel (modules with a manifest, lifetimes, slots, pipelines, registries), with world memory and fair play moved onto it as modules and `docs/framework.md` |
| [#280](https://github.com/mindcraft-ce/mindcraft-ce/pull/280) | `!goal` as a module on Mindcraft-CE's framework, with four fixes: `!stfu` stops a goal that waits on a chat with another bot, a waiting goal survives a restart, an empty `!goal("")` is refused, and a command that can't be blocked stays in the command docs. **Not on `main`:** it is built on code this fork hasn't merged yet |
| [#281](https://github.com/mindcraft-ce/mindcraft-ce/pull/281) | `!attack zombie 3` means three zombies, and a command named inside a sentence isn't run; generated code can declare a `bot` of its own; `moveAway` and fleeing say truly whether the bot got away; a failed save after a Brain's task doesn't end the process. **Not on `main`:** most of it mends changes this fork hasn't merged yet |
| [#282](https://github.com/mindcraft-ce/mindcraft-ce/pull/282) | The watchdog, settings and pickup tests wait for what they check: some failed every time on a machine that drops a connection to a closed port, and one now and then on a busy one |
| [#283](https://github.com/mindcraft-ce/mindcraft-ce/pull/283) | The end of a conversation between bots reaches the other bot, however each calls its tools, and asks no model: a forgotten bot went on asking its model for an answer. Also a third bot turned away each time, a conversation taken up after a restart, and a failed request said to people and not to the other bot |
| [#284](https://github.com/mindcraft-ce/mindcraft-ce/pull/284) | A model's stop halts the bot and doesn't drop what a player asked for, a stopped follow doesn't start again, and a Brain is given everything said in a row |
| [#285](https://github.com/mindcraft-ce/mindcraft-ce/pull/285) | A model on text commands goes on with its answer after its own `!stop`; answers begun earlier still end |
| [#286](https://github.com/mindcraft-ce/mindcraft-ce/pull/286) | `placeBlock` steps back from the spot on foot, without digging or building, and a skill that walks with limits of its own puts the pathfinder's movements back |
| [#287](https://github.com/mindcraft-ce/mindcraft-ce/pull/287) | Collecting water fills a bucket at a pond, where every source has more water beside it |
| [#288](https://github.com/mindcraft-ce/mindcraft-ce/pull/288) | The search for a way to a mob or an item goes by how far it has looked, not by the clock alone: on a busy computer its 100 ms ran out before it got going, and a zombie a few steps away counted as out of reach |
| [#290](https://github.com/mindcraft-ce/mindcraft-ce/pull/290) | A player's plain "stop" ends a `!goal` too: the bot said "Stopped." and went back to it seconds later |
| [#291](https://github.com/mindcraft-ce/mindcraft-ce/pull/291) | A parched is an archer: the bot raised no shield as one took aim, and fought it as it would a zombie |
| [#292](https://github.com/mindcraft-ce/mindcraft-ce/pull/292) | A fight for a mob that was behind the bot goes for the mob itself once it is in view, not for the spot where it was last seen |
| [#293](https://github.com/mindcraft-ce/mindcraft-ce/pull/293) | A new building that comes into view a piece at a time is noticed whole: the rows seen in the look before its lowest one were left out |
| [#294](https://github.com/mindcraft-ce/mindcraft-ce/pull/294) | A model's thinking is taken out of every reply in one place, unfinished blocks included: generated code, picture descriptions and the choice to answer another bot were read with it |
| [#295](https://github.com/mindcraft-ce/mindcraft-ce/pull/295) | DeepSeek's own API works with native tools: what the model thought goes back with each turn, and the default model is one it has |

## Libraries

Fixes to the libraries are made and tracked in this fork's library forks: each fork's `FORK.md` lists every
change it carries, its pull request upstream and that pull request's state. How the forks are kept is in
[library-forks.md](library-forks.md), and which are pinned in
[core-hooks.md](core-hooks.md#dependencies-pinned-to-a-branch).

| Library | Its offers |
|---|---|
| mineflayer, its 26.4 branch (VolmitSoftware/mineflayer), and the Bedrock adapter (Pix3lPirat3/mineflayer) | [FORK.md](https://github.com/lantern-eight/mineflayer/blob/integration/FORK.md) |
| mineflayer-pathfinder | [FORK.md](https://github.com/lantern-eight/mineflayer-pathfinder/blob/integration/FORK.md) |
| minecraft-protocol's 26.4 branch (VolmitSoftware/node-minecraft-protocol) | [FORK.md](https://github.com/lantern-eight/node-minecraft-protocol/blob/integration/FORK.md) |
| minecraft-data | [FORK.md](https://github.com/lantern-eight/minecraft-data/blob/integration/FORK.md) |
| prismarine-physics, and the Bedrock physics (Pix3lPirat3/prismarine-physics) | [FORK.md](https://github.com/lantern-eight/prismarine-physics/blob/integration/FORK.md) |
| prismarine-block | [FORK.md](https://github.com/lantern-eight/prismarine-block/blob/integration/FORK.md) |
| prismarine-chunk's Bedrock branch (Pix3lPirat3/prismarine-chunk) | [FORK.md](https://github.com/lantern-eight/prismarine-chunk/blob/integration/FORK.md) |
| prismarine-registry's Bedrock branch (mc-zuri/prismarine-registry) | [FORK.md](https://github.com/lantern-eight/prismarine-registry/blob/integration/FORK.md) |
| bedrock-protocol | [FORK.md](https://github.com/lantern-eight/bedrock-protocol/blob/integration/FORK.md) |

One library this fork doesn't use has a report of its own: [nxg-org/mineflayer-util-plugin#109](https://github.com/nxg-org/mineflayer-util-plugin/pull/109),
version checks don't throw on a Bedrock registry. A report only: the library is GPL-3.0, so nothing from it is
used here.

### The Bedrock Adapter: Found, Not Offered

Shapes in the adapter that differ from mineflayer on Java, each put right in
`src/agent/bedrock/java_shapes.js`:

- `bot.openContainer` returns nothing where Java returns the window.
- `recipesFor` and `recipesAll` return the adapter's own recipe shape, not prismarine-recipe's.
- A click that changes a block needs the world's update before the next click on it; Java code doesn't wait.
