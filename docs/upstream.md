# Offered Upstream

Fixes this fork has made to Mindcraft-CE's code and offered back. Each one is already on `framework`, so this
fork doesn't wait on them. When one is merged upstream, the next update brings a change this fork already has, and
goes in cleanly. Each pull request says why the fix is needed and how it was tested.

How a fix is made and offered is in [AGENTS.md](../AGENTS.md), "Fixes to Inherited Code".

*As of `2.0.0`, on Mindcraft-CE's `develop` through `8aa43f5b`.* A line is removed once its fix is merged
upstream and this line is on code that has it. A fix that is declined stays on `framework`, and its line says so.

## Mindcraft-CE

Pull requests to [mindcraft-ce/mindcraft-ce](https://github.com/mindcraft-ce/mindcraft-ce), on `develop`, the
branch this fork is built on. Each fix comes from a `fix/...` branch of this repository, cut from `develop`, so
it holds the fix and nothing else. #263 is not a fix: it offers this line's way of attaching a feature.

| Pull request | Fix |
|---|---|
| [#264](https://github.com/mindcraft-ce/mindcraft-ce/pull/264) | The pathfinder patch opens every door, trapdoor and fence gate a hand opens, found by name, not only those in the pathfinder's `interactable.json`, which leaves out the newer woods and copper: a bot dug through a cherry or bamboo door instead of clicking it open. Merged into `develop` after `8aa43f5b` |
| [#262](https://github.com/mindcraft-ce/mindcraft-ce/pull/262) | An explosion is heard on Java 1.21.2 to 1.21.8, where the packet gives the blast's middle as `x`, `y` and `z` on the packet itself and not as a `center`: the edition seam read `center` alone, so on those versions perception never heard a blast. Made on Mindcraft-CE's code first, and merged into `develop` after `8aa43f5b`: this line, on 26.3, whose packet has a `center`, takes it with its next merge of `develop` |
| [#263](https://github.com/mindcraft-ce/mindcraft-ce/pull/263) | This line's framework offered to Mindcraft-CE: the kernel (modules with a manifest, lifetimes, slots, pipelines, registries), with world memory and fair play moved onto it as modules and `docs/framework.md`. Open |

## Libraries

Fixes to the libraries are made and tracked in this fork's library forks: each fork's `FORK.md` lists every
change it carries, its pull request upstream and that pull request's state. How the forks are kept is in
[library-forks.md](library-forks.md), and which are pinned in
[core-hooks.md](core-hooks.md#dependencies-pinned-to-a-branch).

| Library | Its offers |
|---|---|
| mineflayer, and the Bedrock adapter (Pix3lPirat3/mineflayer) | [FORK.md](https://github.com/lantern-eight/mineflayer/blob/integration/FORK.md) |
| mineflayer-pathfinder | [FORK.md](https://github.com/lantern-eight/mineflayer-pathfinder/blob/integration/FORK.md) |
| minecraft-data | [FORK.md](https://github.com/lantern-eight/minecraft-data/blob/integration/FORK.md) |
| prismarine-physics, and the Bedrock physics (Pix3lPirat3/prismarine-physics) | [FORK.md](https://github.com/lantern-eight/prismarine-physics/blob/integration/FORK.md) |
| prismarine-block | [FORK.md](https://github.com/lantern-eight/prismarine-block/blob/integration/FORK.md) |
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
