# Offered Upstream

Fixes this fork has made to Mindcraft-CE's code and offered back. Each one is already on `main`, unless its line
says otherwise, so this fork doesn't wait on them. When one is merged upstream, the next merge of Mindcraft-CE's code
brings a change this fork already has, and goes in cleanly. Each pull request says why the fix is needed and how it was tested.

How a fix is made and offered is in [AGENTS.md](../AGENTS.md), "Fixes to Inherited Code".

*On Mindcraft-CE's `develop` through `d47d7429`.* A line is removed once its fix is merged
upstream and this fork is on code that has it. A fix that is declined stays on `main`, and its line says so.

## Mindcraft-CE

Pull requests to [mindcraft-ce/mindcraft-ce](https://github.com/mindcraft-ce/mindcraft-ce), on `develop`, the
branch this fork is built on. Each fix comes from a `fix/...` branch of this repository, cut from `develop`, so
it holds the fix and nothing else. #289 is not a fix: it moves a part of Mindcraft-CE onto the framework both share.

#289 to #300 are merged, all on 2026-12-24 (UTC), and are listed until this fork has merged Mindcraft-CE's code that far.
#301 is open.

| Pull request | Fix |
|---|---|
| [#289](https://github.com/mindcraft-ce/mindcraft-ce/pull/289) | The camera (`allow_vision`) as a module on the framework, as it is here (`src/agent/vision/`) |
| [#290](https://github.com/mindcraft-ce/mindcraft-ce/pull/290) | A player's plain "stop" ends a `!goal` too: the bot said "Stopped." and went back to it seconds later |
| [#291](https://github.com/mindcraft-ce/mindcraft-ce/pull/291) | A parched is an archer: the bot raised no shield as one took aim, and fought it as it would a zombie |
| [#292](https://github.com/mindcraft-ce/mindcraft-ce/pull/292) | A fight for a mob that was behind the bot goes for the mob itself once it is in view, not for the spot where it was last seen |
| [#293](https://github.com/mindcraft-ce/mindcraft-ce/pull/293) | A new building that comes into view a piece at a time is noticed whole: the rows seen in the look before its lowest one were left out |
| [#294](https://github.com/mindcraft-ce/mindcraft-ce/pull/294) | A model's thinking is taken out of every reply in one place, unfinished blocks included: generated code, picture descriptions and the choice to answer another bot were read with it |
| [#295](https://github.com/mindcraft-ce/mindcraft-ce/pull/295) | DeepSeek's own API works with native tools: what the model thought goes back with each turn, and the default model is one it has |
| [#296](https://github.com/mindcraft-ce/mindcraft-ce/pull/296) | A single hit goes by whether the mob is within reach after the walk to it: one that came to the bot while its walk failed was not hit, and one that had walked off was swung at from any distance |
| [#297](https://github.com/mindcraft-ce/mindcraft-ce/pull/297) | A bot that stands still to dig or place beside a door isn't taken for stuck: after 1.2 seconds the door was opened |
| [#298](https://github.com/mindcraft-ce/mindcraft-ce/pull/298) | No crafting table or furnace goes where a mob is standing, which the server refuses |
| [#299](https://github.com/mindcraft-ce/mindcraft-ce/pull/299) | `!goToSurface` goes on after a walk that got higher but not all the way |
| [#300](https://github.com/mindcraft-ce/mindcraft-ce/pull/300) | A mob knocked just out of reach that doesn't come on by itself is gone after: `defendSelf` stood in front of it for good |
| [#301](https://github.com/mindcraft-ce/mindcraft-ce/pull/301) | A mob the bot saw lying dead counts as killed, whichever way it looked a moment before and after |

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
