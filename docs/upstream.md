# Offered Upstream

Fixes this fork has made to code it inherited, and offered back to the project the code came from. Each one is
already on `main` (or, for a library, in the copy `package.json` pins), so this fork doesn't wait on them. When
one is merged upstream, the next update brings a change this fork already has, and goes in cleanly. Each pull
request says why the fix is needed and how it was tested.

How a fix is made and offered is in [CLAUDE.md](../CLAUDE.md), "Fixes to Inherited Code". Libraries pinned to
unreleased work, and the release each waits for, are in
[core-hooks.md](core-hooks.md#dependencies-pinned-to-a-branch).

*As of `1.43.3-bedrock.1.45.3`.* A line is removed once its fix is merged upstream and this fork is on a release
that has it. A fix that is declined stays on `main`, and its line says so.

## Mindcraft-CE

Pull requests to [mindcraft-ce/mindcraft-ce](https://github.com/mindcraft-ce/mindcraft-ce), on `develop`, the
branch this fork is built on. Each comes from a `fix/...` branch of this repository, cut from `develop`, so it
holds the fix and nothing else.

### Open

| Pull request | Fix |
|---|---|
| [#163](https://github.com/mindcraft-ce/mindcraft-ce/pull/163) | A walk stops for a block the held tool can't harvest only when it would also take more than two seconds to break, so snow without a shovel no longer ends a walk |
| [#169](https://github.com/mindcraft-ce/mindcraft-ce/pull/169) | Route planning leaves out the blocks a walk would stop digging, and goes round them (builds on #163) |
| [#175](https://github.com/mindcraft-ce/mindcraft-ce/pull/175) | Asking whether the bot can walk to a mob or an item reads the whole path search, not only its first 40 ms, so a monster seen near by is fled or fought |
| [#177](https://github.com/mindcraft-ce/mindcraft-ce/pull/177) | A drop lying on a block lower than a full one (farmland, a slab, a path) is picked up from beside it, and a pick-up walk ends in water only for a drop that is in water, so a drop beside a field's water is no longer fetched by wading in. And a drop on top of something two blocks high is picked up from its foot |
| [#180](https://github.com/mindcraft-ce/mindcraft-ce/pull/180) | An Andy key set in the environment is used when `keys.json` still holds the `"optional"` placeholder copied from `keys.example.json`, so the bot isn't held to the anonymous limits |
| [#189](https://github.com/mindcraft-ce/mindcraft-ce/pull/189) | A chat reply long enough to be sent in pieces no longer runs a slash command where a piece would start with `/`, after any spaces: `openChat` swaps that slash for one that looks the same and runs nothing |
| [#191](https://github.com/mindcraft-ce/mindcraft-ce/pull/191) | A bot kicked or disconnected while playing exits through `cleanKill`, which saves its history, instead of exiting at once from the handlers bound before login |
| [#192](https://github.com/mindcraft-ce/mindcraft-ce/pull/192) | What the modes say reaches chat at most once every 2 s, and the same line at most once every 30 s, so a reflex firing every update no longer gets the bot kicked for spam (from hashtagakiaki's fork) |
| [#193](https://github.com/mindcraft-ce/mindcraft-ce/pull/193) | No mode starts while the bot is dead, and the hit that killed it is forgotten, so it doesn't run off after it respawns (from hashtagakiaki's fork) |
| [#194](https://github.com/mindcraft-ce/mindcraft-ce/pull/194) | The stop sequence is left out only for the model families that refuse it, matched by name, instead of for any model with a "5" in its name (from Kizuno18's and marlucool's forks) |
| [#195](https://github.com/mindcraft-ce/mindcraft-ce/pull/195) | An Ollama thinking model whose answer is empty is asked again once, and then its reasoning stands in (from Kizuno18's fork) |
| [#196](https://github.com/mindcraft-ce/mindcraft-ce/pull/196) | `isHostile` leaves out endermen, zombified piglins and the other mobs that only fight back (from Kizuno18's fork) |
| [#197](https://github.com/mindcraft-ce/mindcraft-ce/pull/197) | A reply to a player is kept when a newer prompt starts (from Kizuno18's fork) |
| [#198](https://github.com/mindcraft-ce/mindcraft-ce/pull/198) | The MindServer kills and restarts an agent whose socket dropped and whose process is still running a minute later (from Kizuno18's fork) |
| [#199](https://github.com/mindcraft-ce/mindcraft-ce/pull/199) | Block and item names with the `minecraft:` namespace are found, and a block search refuses names the game doesn't know only when none is known (idea from hashtagakiaki's fork) |
| [#200](https://github.com/mindcraft-ce/mindcraft-ce/pull/200) | `craftRecipe` waits for crafted armor to go on (from magic-sword's fork) |
| [#201](https://github.com/mindcraft-ce/mindcraft-ce/pull/201) | `craftRecipe` uses the recipe the bot can make as many times as asked (idea from hashtagakiaki's fork) |
| [#202](https://github.com/mindcraft-ce/mindcraft-ce/pull/202) | The walk's stuck helper leaves an open door, gate or trapdoor alone (from Kizuno18's fork) |
| [#203](https://github.com/mindcraft-ce/mindcraft-ce/pull/203) | `goToBed` gets out of bed when it is stopped (from fdsf53451001's fork) |
| [#204](https://github.com/mindcraft-ce/mindcraft-ce/pull/204) | `getNearestFreeSpace` leaves out the cells the bot's body fills |
| [#205](https://github.com/mindcraft-ce/mindcraft-ce/pull/205) | `placeBlock` fails as a placement, not with a thrown error, when it can't step off the cell it is to place in |
| [#206](https://github.com/mindcraft-ce/mindcraft-ce/pull/206) | `goToBed` passes over a bed someone is in (from russellpwirtz's fork) |
| [#207](https://github.com/mindcraft-ce/mindcraft-ce/pull/207) | `goToPlayer`, `goToNearestBlock` and `goToNearestEntity` return whether the walk got there (from marlucool's fork) |
| [#208](https://github.com/mindcraft-ce/mindcraft-ce/pull/208) | `followPlayer` waits for a player out of view and says why it can't follow, and a failed follow isn't resumed (from fdsf53451001's fork) |
| [#209](https://github.com/mindcraft-ce/mindcraft-ce/pull/209) | A player is found by name in any case (from Kizuno18's fork) |
| [#210](https://github.com/mindcraft-ce/mindcraft-ce/pull/210) | `placeBlock` builds off a block that doesn't act when clicked, and sneaks when it has to build off one that does (from aeromechanic000's and Kizuno18's forks) |
| [#211](https://github.com/mindcraft-ce/mindcraft-ce/pull/211) | `giveToPlayer` tosses from 2.6 to 3.6 blocks off, stepping back when the walk up ends nearer, so the stack lands within reach of a player who stays still (follows #162) |
| [#212](https://github.com/mindcraft-ce/mindcraft-ce/pull/212) | Collecting digs a block in front of the bot that mineflayer's raycast dig calls "not in view" over a rounding error, at the side a ray from the eyes comes in by |
| [#213](https://github.com/mindcraft-ce/mindcraft-ce/pull/213) | A throwaway test server's folder is named with its port as well as its start time, so two live scripts started together don't share one |

### Merged, With a Difference Kept

Every other fix this fork has offered Mindcraft-CE is in `develop`, and this fork is on a release that has it.
Two of them, #138 and #140 (creepers and running from mobs), were closed and merged as one in the maintainer's
own form, [#145](https://github.com/mindcraft-ce/mindcraft-ce/pull/145), which this fork takes. In one,
[#132](https://github.com/mindcraft-ce/mindcraft-ce/pull/132), the maintainer chose other wording, and this
fork keeps its own:
`getFirstBlockAboveHead` stops at the first spot it has no block for and says "unknown (incomplete scan)" on
`develop`, where this fork says how far up that spot is ("unknown (2 blocks up)"). Under fair play that spot
is one the bot hasn't seen, not a scan that failed, and its height is what tells the model how much open space
there is.

## Libraries

| Library | Pull request or issue | Fix |
|---|---|---|
| mineflayer | [PrismarineJS/mineflayer#4231](https://github.com/PrismarineJS/mineflayer/pull/4231) | `_syncWindow` waits for the answer to its own click, not an older copy of the window still on its way. This fork's chest sorting waits for the last copy itself |
| mineflayer | [PrismarineJS/mineflayer#4232](https://github.com/PrismarineJS/mineflayer/pull/4232) | `moveSlotItem` checks the open window's cursor, not the inventory's. This fork's chest sorting makes its own clicks |
| mineflayer | [PrismarineJS/mineflayer#4257](https://github.com/PrismarineJS/mineflayer/pull/4257) | A dig finishes when its block turns into water (ice over water, a waterlogged block), not only air, instead of being aborted after five seconds |
| mineflayer | [PrismarineJS/mineflayer#4262](https://github.com/PrismarineJS/mineflayer/pull/4262) | A respawn drops the bot's effects; the server sends again only the ones the player keeps |
| minecraft-data | [PrismarineJS/minecraft-data#1348](https://github.com/PrismarineJS/minecraft-data/pull/1348) | 26.3's entity attributes listed in the game's own order (stacked on #1345, the 26.3 data) |
| minecraft-data | [PrismarineJS/minecraft-data#1349](https://github.com/PrismarineJS/minecraft-data/pull/1349) | Bedrock 1.21.60 biomes numbered by Bedrock's own ids |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#406](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/406) | `fullStop()` doesn't shift a Bedrock bot to the middle of its block |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#417](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/417) | Resetting the path drops the walk back after placing a block, and a walk back that gets nowhere is stuck |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#418](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/418) | Once a block placed from the edge is there, the bot stops backing up to the edge |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#420](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/420) | A node whose block is being dug stays where it is until the block is gone, instead of being moved a block up on every partial path update |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#421](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/421) | The blocks the path digs itself don't reset it |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#422](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/422) | A bot that stops is moved to the middle of its block only when there is ground under that middle, not out over a drop it was held back from by the block beside it |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#423](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/423) | What a dig or a placement does after its path is reset no longer resets the next path, unlocks its locks or sets its keys |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#425](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/425) | A dig doesn't start while a block is being placed, so a new part of a route still being searched doesn't take the hand the placement clicks with |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#426](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/426) | Bedrock's spreading water and lava (`flowing_water`, `flowing_lava`) are liquids, and spreading lava is avoided as lava is, not walked into as air |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#427](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/427) | A block a step was to dig that is already gone, or has turned into water, is passed by, instead of a failed dig that drops the path |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#428](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/428) | Every node of a route already reached at the bot's own spot is passed by, so a bot digging down while the search runs doesn't stop before each dig |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#429](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/429) | A node with nothing to stand on in its cell or under it is lowered once, not a block further on every partial path update |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#430](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/430) | While the bot waits to land before a dig it lets go of the keys, so a swimming bot sinks to the floor and digs instead of floating with jump held |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#431](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/431) | The best tool for each kind of block is kept while the items and effects stay the same, instead of every item being tried on every block a search might break |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#432](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/432) | A bot builds a pillar from the middle of its cell, so it doesn't jump from the edge of the block it stepped onto, under the ceiling of the cell it came from, where the server refuses the block under it |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#433](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/433) | A swimmer under a roof breaks it to get up out of water, and under ice climbs out onto its edge; the walk digs the roof while swimming instead of waiting to stand on the bottom, and steers for the middle of a hole one block wide |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#434](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/434) | Sand or gravel that falls back into a cell the step under way dug is dug again, and what can't block the path doesn't reset it, so a bot buried in gravel digs its way out instead of planning again at every block that falls |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#435](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/435) | The walk gets copies of the search's nodes, so a search that runs over more than one tick goes on from the cells it chose, and no longer ends with no path when the goal's own node was handed over before it was looked at |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#436](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/436) | A bot on a ladder digs from where it hangs, sneaking to hold on, instead of waiting to stand on the ground: a block to dig at the top of a ladder no longer sends it back down to the ladder's foot |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#437](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/437) | A bot with its head in a block (sand or gravel fallen onto it) digs that block before anything on its route, without turning, and again while more falls in, instead of digging the blocks beside it while it loses health |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#438](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/438) | A path fitted to where the bot is by now keeps the node before one that digs or places, so a bot that steps aside to dig the block it stands on doesn't dig it from on top |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#439](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/439) | A swimming bot that has risen past the next nodes of a route straight up its column passes them by, instead of floating over a node it can't come down to until the step is given up as stuck |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#440](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/440) | A swimming bot a block or more over the node it is making for lets go of the jump key and sinks to it, instead of floating over a route along the bottom |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#442](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/442) | A column of vines down a cliff or a trunk is a way down, slid down from the lowest vine passed, where a drop past `maxDropDown` was no move at all; the walk to it goes at walking speed and steers to come to rest near the wall the vines hang on, instead of carrying on past the column |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#443](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/443) | A search started in the air with a full block in the feet's cell (a pillar's block that landed late) starts on top of it, not inside it where only digging leads on |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#444](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/444) | A path planned again while the bot is in the air (a pillar's block that did not take) waits for the bot to land, instead of searching from over air where no move leads on |
| mineflayer-pathfinder | [PrismarineJS/mineflayer-pathfinder#445](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/445) | With a goal and no route to walk this tick (a search still running, or a reset that kept the keys held), the bot lets go of the walking keys and stands, instead of walking on unsteered with the last route's keys |
| prismarine-block | [PrismarineJS/prismarine-block#136](https://github.com/PrismarineJS/prismarine-block/pull/136) | Bedrock `getSignText` reads `FrontText` and `BackText`, and no longer throws |
| prismarine-physics | [PrismarineJS/prismarine-physics#173](https://github.com/PrismarineJS/prismarine-physics/pull/173) | A player who holds sneak in water sinks, as the game's client makes it (1.13 and later) |
| prismarine-physics | [Pix3lPirat3/prismarine-physics#1](https://github.com/Pix3lPirat3/prismarine-physics/pull/1) | On Bedrock a player climbs a ladder or a vine by jumping, not only by walking into a block: a vine has no block to walk into. Offered to the branch of the Bedrock physics ([PrismarineJS/prismarine-physics#152](https://github.com/PrismarineJS/prismarine-physics/pull/152)), which isn't merged yet |
| mineflayer-util-plugin | [nxg-org/mineflayer-util-plugin#109](https://github.com/nxg-org/mineflayer-util-plugin/pull/109) | Version checks don't throw on a Bedrock registry. A report only: the library is GPL-3.0, so nothing from it is used here |
| bedrock-protocol | [PrismarineJS/bedrock-protocol#846](https://github.com/PrismarineJS/bedrock-protocol/issues/846) (issue) | `ping()` ignores `raknetBackend` |

### The Bedrock Adapter

Bedrock Edition runs on [Pix3lPirat3/mineflayer](https://github.com/Pix3lPirat3/mineflayer)'s
`feat/bedrock-edition-adapter` branch, not yet merged into mineflayer
([PrismarineJS/mineflayer#4145](https://github.com/PrismarineJS/mineflayer/issues/4145)). Each fix below is a
pull request to that branch from its own `bedrock-fix/...` branch on
[lantern-eight/mineflayer](https://github.com/lantern-eight/mineflayer). All of them are combined on that
fork's `bedrock-combined` branch, which the `bedrock` branch pins.

| Pull request | Fix |
|---|---|
| [#1](https://github.com/Pix3lPirat3/mineflayer/pull/1) | `bot.craft` keeps the server's stack id on the crafted item |
| [#2](https://github.com/Pix3lPirat3/mineflayer/pull/2) | `bot.withdraw` keeps the server's stack id on an item taken into an empty slot |
| [#3](https://github.com/Pix3lPirat3/mineflayer/pull/3) | Clicks use the block the world holds now, not the caller's stale copy |
| [#4](https://github.com/Pix3lPirat3/mineflayer/pull/4) | `bot.dig` lets go of a block once it's broken |
| [#5](https://github.com/Pix3lPirat3/mineflayer/pull/5) | A bot that isn't steering takes the server's corrections to its position |
| [#6](https://github.com/Pix3lPirat3/mineflayer/pull/6) | A bucket clicks the liquid or block in view, not the air |
| [#7](https://github.com/Pix3lPirat3/mineflayer/pull/7) | At most two ticks of movement made up after the bot stalls |
| [#8](https://github.com/Pix3lPirat3/mineflayer/pull/8) | A barrel's and a shulker box's slots are named by their own container id |
| [#9](https://github.com/Pix3lPirat3/mineflayer/pull/9) | A barrel reopened just after closing waits until it shows shut |
| [#10](https://github.com/Pix3lPirat3/mineflayer/pull/10) | `move` fires every tick the bot moved or turned |
| [#11](https://github.com/Pix3lPirat3/mineflayer/pull/11) | `openVillager` never hands back an earlier villager's trade window, and its `close()` works |
| [#12](https://github.com/Pix3lPirat3/mineflayer/pull/12) | Trading and the work stations send the result type their game version expects |
| [#13](https://github.com/Pix3lPirat3/mineflayer/pull/13) | `withdraw` and `deposit` move an amount across stacks, as on Java |
| [#14](https://github.com/Pix3lPirat3/mineflayer/pull/14) | A chunk's biomes are read when its blocks come by subchunk request |
| [#15](https://github.com/Pix3lPirat3/mineflayer/pull/15) | A loom puts in only the one dye a pattern uses |
| [#16](https://github.com/Pix3lPirat3/mineflayer/pull/16) | `consume()` eats the way the game's client does |
| [#17](https://github.com/Pix3lPirat3/mineflayer/pull/17) | `clearControlStates()` lets go of each key through `setControlState()`, as on Java. Also put right on the bot in `java_shapes.js` |
| [#18](https://github.com/Pix3lPirat3/mineflayer/pull/18) | A drop from the main inventory opens the inventory screen for it, so an item just taken out of a chest can be thrown |
| [#19](https://github.com/Pix3lPirat3/mineflayer/pull/19) | `recipesFor` counts every ingredient against what the bot holds. Also put right on the bot in `java_shapes.js` |
| [#20](https://github.com/Pix3lPirat3/mineflayer/pull/20) | `craft` closes the screen it opened. Also put right on the bot in `java_shapes.js` |
| [#21](https://github.com/Pix3lPirat3/mineflayer/pull/21) | A whole stack clicked into or out of a barrel or a shulker box names their slots as #8 does |
| [#22](https://github.com/Pix3lPirat3/mineflayer/pull/22) | A blast furnace and a smoker get the furnace window calls, with their own name for the input slot |
| [#23](https://github.com/Pix3lPirat3/mineflayer/pull/23) | One input per tick, and a server correction replayed from its tick instead of setting the bot back to it. Builds on #7 and replaces its two-tick cap |
| [#24](https://github.com/Pix3lPirat3/mineflayer/pull/24) | Says ready to respawn in answer to the server's search for a spawn point. Said only at the moment of death, it came too early when the server reported the death first, and the bot stayed dead |
| [#25](https://github.com/Pix3lPirat3/mineflayer/pull/25) | A dig is done when its block turns into water, not only air. Ice dug over water turns into water, and the dig waited for air until it was stopped as aborted |
| [#26](https://github.com/Pix3lPirat3/mineflayer/pull/26) | A late answer from the server naming the hotbar slot the bot has just left doesn't move the bot back to it. After placing a block and taking its pickaxe out, the bot believed it held the block again |
| [#27](https://github.com/Pix3lPirat3/mineflayer/pull/27) | A dig that was stopped does nothing more and leaves the next dig alone: each dig keeps its own state, where all of them shared one, and a dig begun while another is under way stops that one first. Builds on #4 and #25 |
| [#28](https://github.com/Pix3lPirat3/mineflayer/pull/28) | A dig that is stopped says so at once, as on Java, not a twentieth of a second later, when its end was taken for the end of the dig begun after it. Builds on #27 |
| [#29](https://github.com/Pix3lPirat3/mineflayer/pull/29) | `dig` asked for with `'ignore'` doesn't turn to the block first, as on Java. It skipped the look only for `false`. Builds on #28 |

### Found, Not Offered

Shapes in the adapter that differ from mineflayer on Java, each put right in
`src/agent/bedrock/java_shapes.js`:

- `bot.openContainer` returns nothing where Java returns the window.
- `recipesFor` and `recipesAll` return the adapter's own recipe shape, not prismarine-recipe's.
- A click that changes a block needs the world's update before the next click on it; Java code doesn't wait.

## Working on a Library Fix

The libraries this fork pins are forked under [lantern-eight](https://github.com/lantern-eight). To fix one,
clone the fork outside this repository and add the original as a second remote. Each fix is a commit on the
fork's combined branch (the one the pin points at), and the same fix on a branch of its own from the
library's head, which is what is offered upstream once this fork's release has it.

| Fork | Its combined branch | Testing it |
|---|---|---|
| `mineflayer` (the Bedrock adapter) | `bedrock-combined`, on the adapter's `feat/bedrock-edition-adapter` | Link this repository's `node_modules` into the clone, then `npx -y mocha@11.0.1 --exit test/bedrock/*.test.js` and `npx -y standard@17`. Ten of the adapter's own tests and four lint errors in its files fail before any change of ours |
| `mineflayer-pathfinder` | `bedrock-combined` (2.4.5 with PrismarineJS/mineflayer-pathfinder#388) | Its own `npm install`, then `npx mocha` |
| `minecraft-data` | `pc26_3-combined` | `npx -y ajv-cli@5 validate --strict=false` against its schemas |
| `node-minecraft-data` | `pc26_3-combined` (the data as files, not a submodule) | Its own `npm install` and tests |
| `prismarine-block`, `mineflayer-util-plugin` | None: one `fix/...` branch each | Their own `npm install` and tests |

Testing against this repository's `node_modules` tests the copy installed here, not the clone, except for
files the clone's own tests load by path.
