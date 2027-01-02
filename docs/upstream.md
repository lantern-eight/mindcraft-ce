# Offered Upstream

Fixes this fork has made to Mindcraft-CE's code and offered back. Each one is already on `main`, unless its line
says otherwise, so this fork doesn't wait on them. When one is merged upstream, the next merge of Mindcraft-CE's code
brings a change this fork already has, and goes in cleanly. Each pull request says why the fix is needed and how it was tested.

How a fix is made and offered is in [AGENTS.md](../AGENTS.md), "Fixes to Inherited Code".

*On Mindcraft-CE's `develop` through `257f13a9`.* A line is removed once its fix is merged
upstream. A fix that is declined stays on `main`, and its line says so.

## Mindcraft-CE

Pull requests to [mindcraft-ce/mindcraft-ce](https://github.com/mindcraft-ce/mindcraft-ce), on `develop`, the
branch this fork is built on. Each fix comes from a `fix/...` branch of this repository, cut from `develop`, so
it holds the fix and nothing else.

| Pull request | Fix |
|---|---|
| [#322](https://github.com/mindcraft-ce/mindcraft-ce/pull/322) | A bot started at its usage limit uses its embedding model again once the limit lifts. **Closed** by this fork: Mindcraft-CE doesn't count embeddings against a limit, so there none is ever held back. This fork counts them and needs the fix, which can be offered again with the counting |
| [#341](https://github.com/mindcraft-ce/mindcraft-ce/pull/341) | `!searchForEntity` takes a range under 32 blocks |
| [#342](https://github.com/mindcraft-ce/mindcraft-ce/pull/342) | `console.log` in the model's code shows the model every value it was given, not only the first |
| [#343](https://github.com/mindcraft-ce/mindcraft-ce/pull/343) | `!fillBlocks` keeps the facing and the half asked for. Mindcraft-CE's `placeBlock` turns nothing else, so this fork's stays the wider one |
| [#344](https://github.com/mindcraft-ce/mindcraft-ce/pull/344) | `attackEntity` gives up on a mob it can't get to, and says so |
| [#345](https://github.com/mindcraft-ce/mindcraft-ce/pull/345) | The tokens of requests through the Claude Code CLI are counted |
| [#347](https://github.com/mindcraft-ce/mindcraft-ce/pull/347) | Two tests, of a mode taking over and of the viewer's status, pass on a busy computer |
| [#348](https://github.com/mindcraft-ce/mindcraft-ce/pull/348) | The watchdog's test agent stays stopped once its test is over |
| [#349](https://github.com/mindcraft-ce/mindcraft-ce/pull/349) | Armor that can't be put on right after it is picked up no longer ends the bot's process |
| [#350](https://github.com/mindcraft-ce/mindcraft-ce/pull/350) | After a death the bot has the first slot in hand, as the server has it |
| [#351](https://github.com/mindcraft-ce/mindcraft-ce/pull/351) | Health is rounded up, so only a dead bot reads 0 |
| [#352](https://github.com/mindcraft-ce/mindcraft-ce/pull/352) | "Nearby Bot Players" lists the bots that are near, and the rest of the game's on a line of their own |
| [#353](https://github.com/mindcraft-ce/mindcraft-ce/pull/353) | A goal completed by a name it hasn't got is answered with the open goals |
| [#354](https://github.com/mindcraft-ce/mindcraft-ce/pull/354) | A Brain that calls a tool only its jobs have is told how to have it done |
| [#355](https://github.com/mindcraft-ce/mindcraft-ce/pull/355) | A job that may look for a mob may attack it, and `requestTools` takes a skill's name |
| [#356](https://github.com/mindcraft-ce/mindcraft-ce/pull/356) | Arguments a model wrote into the text of another are taken apart |
| [#357](https://github.com/mindcraft-ce/mindcraft-ce/pull/357) | Requests for a memory summary, and whether to answer a bot, have a message of their own instead of "_" |
| [#358](https://github.com/mindcraft-ce/mindcraft-ce/pull/358) | A memory summary far too short is asked for again, and the last ten memories are kept |
| [#359](https://github.com/mindcraft-ce/mindcraft-ce/pull/359) | A different job takes the place of the one under way, and the same one in other words reaches it whole |
| [#360](https://github.com/mindcraft-ce/mindcraft-ce/pull/360) | What was handed over is counted as it is picked up |
| [#361](https://github.com/mindcraft-ce/mindcraft-ce/pull/361) | A hand-over takes the last step into range, and reaches someone down in a hole |
| [#362](https://github.com/mindcraft-ce/mindcraft-ce/pull/362) | `!consume` says what wasn't eaten and why, and what a meal gave. Buckets of fish are no food |
| [#363](https://github.com/mindcraft-ce/mindcraft-ce/pull/363) | A hurt bot looks out for mobs while it eats, and lets an attack end before its meal |
| [#364](https://github.com/mindcraft-ce/mindcraft-ce/pull/364) | A bed is turned the way there is room for its head |
| [#365](https://github.com/mindcraft-ce/mindcraft-ce/pull/365) | Digging stairs down takes each step at the first try |
| [#366](https://github.com/mindcraft-ce/mindcraft-ce/pull/366) | A swimming bot stays within reach of the block it digs. A change to mineflayer-pathfinder, which Mindcraft-CE carries as a patch |
| [#367](https://github.com/mindcraft-ce/mindcraft-ce/pull/367) | `!goToSurface` ends on the shore, and knows the surface on a path, a slab or farmland |
| [#368](https://github.com/mindcraft-ce/mindcraft-ce/pull/368) | A walk that is told to stop is over. This fork's goes on with every walk off a block its tools would waste, which Mindcraft-CE's routes never cross |
| [#369](https://github.com/mindcraft-ce/mindcraft-ce/pull/369) | An action that is cut short says why, and what it had done |
| [#370](https://github.com/mindcraft-ce/mindcraft-ce/pull/370) | `!searchForBlock` says how far it really looked |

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
