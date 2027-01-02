# Attribution and Licenses

This repository holds work under two licenses. Most of it is inherited and stays under the license it came
with. What this fork adds is given to the public domain.

| Part | License | Notice |
|---|---|---|
| **Inherited code:** everything that came from Mindcraft and Mindcraft-CE, which is every file not listed in the next two rows | [MIT](LICENSE) | Copyright (c) 2024 Kolby Nottingham, and the Mindcraft and Mindcraft-CE contributors |
| **This fork's additions:** the files listed under "What This Fork Added" below | [CC0 1.0 Universal](LICENSE-CC0) | No rights reserved |
| **CC0 files from Mindcraft-CE:** the few listed under "CC0 Files That Came With Mindcraft-CE" | [CC0 1.0 Universal](LICENSE-CC0) | No rights reserved |

## What That Means for You

- **You may use all of it**, for any purpose.
- **If you copy inherited code**, keep the MIT copyright and permission notice in [LICENSE](LICENSE) with
  it. That is the MIT License's one condition.
- **If you copy this fork's additions**, there are no conditions. To the extent possible under law, the
  contributors to this fork have waived all copyright and related or neighboring rights to them. Credit is
  welcome and not required.
- **Where this fork edits an inherited file**, the edits are given under CC0 as well, but the file as a
  whole stays under MIT. `docs/core-hooks.md` lists every such edit.

CC0 was chosen so that Mindcraft-CE, or anyone else, can take any piece of this work without asking and
without a new license to track. Much of this fork's own code was written with AI assistance, as the commit
trailers say, and CC0 leaves no question about what rights attach to it.

## Where the Inherited Code Came From

| Project | What it is here | License |
|---|---|---|
| [Mindcraft](https://github.com/mindcraft-bots/mindcraft) | The original LLM agent for Minecraft, by Kolby Nottingham, Max Robinson, Isadora White and its contributors. Described in [Collaborating Action by Action: A Multi-agent LLM Framework for Embodied Reasoning](https://arxiv.org/abs/2504.17950) | MIT |
| [Mindcraft-CE](https://github.com/mindcraft-ce/mindcraft-ce) | The community edition, by [@Sweaterdog](https://github.com/Sweaterdog), [@riqvip](https://github.com/riqvip), [@uukelele](https://github.com/uukelele), [@mrelmida](https://github.com/mrelmida) and its contributors. This fork was built on its `agent-system` branch at commit `6a1ce8b`, and takes its later updates by merge from `develop`, which took that branch in (the latest: `7b436da9`) | MIT |

## Fixes Taken From Other Forks

Fixes to inherited code that someone else made first, in their own fork of Mindcraft-CE. Each is redone or
adapted here with its own test, and stays under the inherited code's MIT License.

| Fork | What was taken | License |
|---|---|---|
| [marlucool/mindcraft-ce](https://github.com/marlucool/mindcraft-ce) | `goToPlayer`, `goToNearestBlock` and `goToNearestEntity` returning whether the walk got there, in `src/agent/library/skills.js` (its branch `upstream/navigation-result-contract`, commits `d8ed517` and `3f861b2`). In `src/models/gpt.js`, matching those models after a provider prefix too (its commit `c8513f0`). That `putInChest` has to stop at a failed walk and close the chest after a failed deposit (`16afa47`), written anew here for all three chest skills. The MindServer refusing pages of other sites, and other sites' names for this computer while it has no token, in `src/mindcraft/security.js` (`f303d847`) | MIT |
| [matthjs/mindcraft-ce](https://github.com/matthjs/mindcraft-ce) | Trying on, slower and slower up to every five minutes, to join a server that is away, in `src/process/agent_process.js` (its commit `110d63b4`), here only for a bot that was never let in, told by the code its process ends with | MIT |
| [JackMuir1/mindcraft](https://github.com/JackMuir1/mindcraft) | The same refusal for the MindServer's pages and files, and for requests that name no page, in `src/mindcraft/mindserver.js` (its commit `928ef754`). Sending `reasoning.effort` as `reasoning_effort` on OpenAI's chat completions, in `src/models/_tool_request.js` (the same commit), here on every path and both ways round | MIT |
| [phwoger/mindcraft-ce](https://github.com/phwoger/mindcraft-ce) | The declared result in the hunting loop of `src/agent/npc/item_goal.js` (its commit `f18b8f6`). In `src/agent/library/skills.js`, `craftRecipe`'s checks that its crafting table found a spot and was placed (`4724168`). Leaving worn armor out of `getInventoryCounts` in `src/agent/library/world.js` (`32a8e91`). The retry in `src/models/novita.js` calling its own method (`f18b8f6`). Listing an agent on the MindServer only after the server check, in `src/mindcraft/mindcraft.js` (`f18b8f6`). `attackNearest` refusing an empty mob type, in `src/agent/library/skills.js` (`6533ada`), and `attackEntity` naming a player it killed (`e16fc01`). The removal of a dead method and unused imports from `src/models/vllm.js` (`f18b8f6`) | MIT |
| [fdsf53451001/mindcraft](https://github.com/fdsf53451001/mindcraft) | `goToBed` getting out of bed when it is stopped, in `src/agent/library/skills.js` (its commit `41d6fbd`). `followPlayer` waiting for a player out of view and saying why it can't follow, and a failed follow not being resumed (`cd3f51a`) | MIT |
| [Kizuno18/mindcraft-upstream](https://github.com/Kizuno18/mindcraft-upstream) | In `src/agent/library/skills.js`, `smeltItem`'s checks that its furnace found a spot, was placed and was found again, with their test `tests/smelt_furnace_placement.test.js` (its commit `2aa4d74`, offered to Mindcraft-CE as its pull request 174). The stuck helper of the walks leaving an open door as it is, and `placeBlock` never hanging a torch under a ceiling and preferring a block that doesn't act when clicked to build off (`00c7300`). Finding a player by name in any case, in `src/agent/library/world.js` (`ee9af9b`). Refusing an OpenAI decision response with no `answers` list, in `src/agent/decisions.js`, with its test (its commit `d6ee1b3`, offered to Mindcraft-CE as its pull request #179). In `src/models/gpt.js`, matching the models that refuse a stop sequence by name instead of by any "5" in it (`9cc4a43`). In `src/models/ollama.js`, catching a thinking model's empty answer (`2e77243`); the answer is now asked for again instead of taken from the reasoning, as Mindcraft-CE merged it. In `src/agent/npc/controller.js`, running one step toward the goals at a time (`eb9f2fe`). In `src/utils/mcdata.js`, leaving endermen and zombified piglins out of `isHostile` (`fd9fe7d`). In `src/models/prompter.js` and `src/agent/agent.js`, keeping a reply to a player that a newer prompt would have superseded (`d8408f4`). The MindServer's watchdog on a hung agent, in `src/mindcraft/mindserver.js`, with its tests (`f9f688b`). In `src/agent/tick_reflexes/reflexes.js`, swinging at a fireball only within a player's reach of the box a player aims at, a block bigger than the ball all round (`0c99620`); here one measure (`src/agent/library/hit_reach.js`) serves the reflex and fair play's reach guard, each by where the ball has flown to | MIT |
| [magic-sword/mindcraft](https://github.com/magic-sword/mindcraft) | Waiting for `craftRecipe`'s armor to go on, in `src/agent/library/skills.js` (its commit `c4f8e07`) | MIT |
| [russellpwirtz/mindcraft](https://github.com/russellpwirtz/mindcraft) | `goToBed` passing over a bed someone is in, in `src/agent/library/skills.js` (its commit `fbf9574`), here looked for by the bed's head | MIT |
| [aeromechanic000/mindcraft-ce-aeromechanic-fork](https://github.com/aeromechanic000/mindcraft-ce-aeromechanic-fork) | Sneaking while `placeBlock` clicks the block it builds off, in `src/agent/library/skills.js` (its branch `avoild_place_block_off_interactable_items`, Mindcraft-CE pull request 13), here only for blocks that act when clicked, and putting the sneak back as it was | MIT |
| [r77tchan/mindcraft](https://github.com/r77tchan/mindcraft) | Claude 4.6 and later on the text path of `src/models/claude.js` (its commits `b7aa235` and `c10134d`): closing a request that ends on an assistant turn with a user turn, room in `max_tokens` for thinking, saying so when a request is declined, and one more try after an empty reply. | MIT |
| [Raven-July/mindcraft-ce-building](https://github.com/Raven-July/mindcraft-ce-building) | In `src/agent/connection_handler.js`, showing an Error's name and message and a reason's text in its own case, with the tests in `tests/disconnection_reason.test.js` (its commit `8d4e2c3`), and guarding `look` and `_placeBlockWithOptions` against a stopped action, in `src/agent/action_context.js` (`4c6490b`), both part of Mindcraft-CE's pull request #178. In `src/agent/agents/system.js`, emptying the queue of notes when a job ends (its branch `fix/conversation-queue-routing`, commit `b5bd98a`), here with what was not read handed back to the Brain. From the same commit, a message that comes in during a conversation's work being read by that work between two calls, and answered once, in `src/agent/agents/task.js` and `system.js`; written anew | MIT |
| [soupscode/mindcraft](https://github.com/soupscode/mindcraft) | In `src/agent/connection_handler.js`, reading a kick reason's text through its NBT wrapping and its translation and extra pieces (its commit `633e988`), and knowing a throttled login (`edf4244`) | MIT |
| [hashtagakiaki/mindcraft](https://github.com/hashtagakiaki/mindcraft) | In `src/agent/modes.js`, holding back how often what the modes say reaches chat (its commit `0eada93`), and starting no mode while the bot is dead, with the damage that killed it forgotten at its death (`85866c3`) | MIT |
| [lianghua1/mindcraft-ce](https://github.com/lianghua1/mindcraft-ce) | Guarding the goodbye chat in `cleanKill`, in `src/agent/agent.js` (its commit `24b8a19`, offered to Mindcraft-CE as its pull request #172) | MIT |
| [akarkin1/mindcraft-fk](https://github.com/akarkin1/mindcraft-fk) | What the chest skills in `src/agent/library/skills.js` had to do better, from its plan for release 0.1.4.17: that `putInChest` moved one stack at most and called that done, and that a full chest left the count untold (`docs/releases/0.1.4.17/PLAN.md`, commit `9c15041`). Written anew here | MIT |
| [jasonpsimon/mindcraft-mcgavin](https://github.com/jasonpsimon/mindcraft-mcgavin), [matthjs/mindcraft-ce](https://github.com/matthjs/mindcraft-ce) | That `craftRecipe`, in `src/agent/library/skills.js`, should say what is short for the recipe the bot is nearest to (`skills/crafting.js`, commit `6c9990a3`), and not name the first wood of the list (`src/agent/library/skills.js`, commit `42157677`). Written anew here as `closestRecipe` in `src/utils/mcdata.js` | MIT |
| [nengoxx/mindcraft](https://github.com/nengoxx/mindcraft) | On text commands, a command that is only named giving way to the call after it, and to a stop, in `src/agent/commands/index.js` (its commit `1c33193`, `matchCommand`), here by this fork's own rules for a bare call and written anew. That an answer ends after three replies in a row whose command can't be read, in `src/agent/agent.js` (`MAX_FAILED_REPLIES`, same commit), written anew round this repo's stall guard | MIT |
| [guanlisheng/mindcraft](https://github.com/guanlisheng/mindcraft) | Sending a profile's `params` with vLLM's requests, in `src/models/vllm.js` (its commit `8a3e4c9c`), here with tools too, and in `src/models/hyperbolic.js` | MIT |
| [RamenLove1/mindcraft](https://github.com/RamenLove1/mindcraft) | That GPT-6 refuses a stop sequence, and cutting the reply here in its place, in `src/models/gpt.js` (its commit `907c5e8e`), here for OpenRouter too | MIT |
| `GS-Rionnag/mindcraft-plus` (no longer public) | The idea of taking e-mail addresses out of the answers of `src/models/claude_code.js` (its commit `49684b3a`), here written anew and leaving one that somebody in the conversation gave | MIT |
| [ACaccel/mindcraft](https://github.com/ACaccel/mindcraft) | Reading the token counts, and the part that came from the cache, out of the Claude Code CLI's answer, in `src/models/claude_code.js` (its commit `2a523cc1`, which prints them), here handed to the usage meter. That what generated code prints keeps every value, objects too, in `src/agent/library/sandbox.js` (`6a1819c4`), here made text where the code itself runs | MIT |

## Code Ported From Other Forks

Code taken from another fork's own work, adapted here with its tests. It stays under that fork's license,
which is the inherited code's MIT License; the file says where it came from.

| Fork | What was taken | License |
|---|---|---|
| [akarkin1/mindcraft-fk](https://github.com/akarkin1/mindcraft-fk) | The keep plan (`keepPlan` in its `packs/storage/storage_logic.js`, release `v0.1.4.17-rc`), which decides what the bot keeps on itself when it puts things away: `src/agent/storage/keep_plan.js`, with its test cases in `tests/storage/storage_keep_plan.test.js` | MIT |
| [akarkin1/mindcraft-fk](https://github.com/akarkin1/mindcraft-fk) | `visitOrder`, the plough's order a farm round visits the cells of a field in (`packs/farming/crop_logic.js`, branch `release/v0.1.4.17-rc`): `src/agent/farming/visit_order.js` | MIT |

## Libraries

Libraries are installed by `npm install` and are not copied into this repository. Each keeps its own
license. The ones this fork's additions lean on most:

| Library | Used for | License |
|---|---|---|
| [Mineflayer](https://github.com/PrismarineJS/mineflayer) and the PrismarineJS libraries | The bot itself, its game data and physics | MIT |
| [minecraft-protocol](https://github.com/PrismarineJS/node-minecraft-protocol) (PrismarineJS) | Speaking the Minecraft protocol | BSD-3-Clause |
| [mineflayer-pathfinder](https://github.com/PrismarineJS/mineflayer-pathfinder) | Walking | MIT |
| [bedrock-protocol](https://github.com/PrismarineJS/bedrock-protocol) (PrismarineJS) | Speaking the Bedrock Edition protocol. Installed through mineflayer, from a fork that adds the HTTP hand-off of current dedicated servers | MIT |
| [nethernet](https://github.com/PrismarineJS/node-nethernet) (PrismarineJS) | The transport under bedrock-protocol that current Bedrock servers speak | MIT |
| [SES](https://github.com/endojs/endo) (Hardened JavaScript) | The compartment that model-written code runs in | Apache-2.0 |
| [espree](https://github.com/eslint/js) (ESLint) | Parsing model-written code to put a stop check in its loops (`src/agent/loop_guard.js`). Installed with ESLint, which lints that code | BSD-2-Clause |
| [node-canvas](https://github.com/Automattic/node-canvas) | Drawing the routing head-to-head's route maps (`tests/live/route_map.js`). Inherited from Mindcraft-CE, which draws its vision camera with it | MIT |
| [three.js](https://github.com/mrdoob/three.js) | The 3D view of the route maps' pages. Inherited from Mindcraft-CE; each page the route maps write carries a copy of it and of its OrbitControls, with their MIT notice | MIT |
| [prismarine-viewer](https://github.com/PrismarineJS/prismarine-viewer) (PrismarineJS) | Drawing the browser view of the bot (`src/agent/browser_view/`): its mesher, its mobs and its block models. Inherited from Mindcraft-CE, which draws its vision camera with it. An optional install, as are the next three | MIT |
| [esbuild](https://github.com/evanw/esbuild) | Putting the browser view's page together from prismarine-viewer's source | MIT |
| [fflate](https://github.com/101arrowz/fflate) | Reading the block models and textures out of a Minecraft client | MIT |
| [events](https://github.com/browserify/events) | Node's events in the browser view's page, for prismarine-viewer | MIT |

Until npm releases support the newest game version, mineflayer and some PrismarineJS libraries are installed
from forks under [`lantern-eight`](https://github.com/lantern-eight), listed in
[Dependencies Pinned to a Branch](docs/core-hooks.md#dependencies-pinned-to-a-branch). The forks keep the
libraries' own licenses.

The Bedrock Edition work is unmerged, so those forks also carry it: the Bedrock edition
adapter for mineflayer and the Bedrock changes to prismarine-chunk, prismarine-block, prismarine-physics and
mineflayer-pathfinder by [Pix3lPirat3](https://github.com/Pix3lPirat3), and the Bedrock block-state support
in prismarine-registry by [mc-zuri](https://github.com/mc-zuri). Each is offered to its library as a pull
request or a design proposal, under that library's MIT license.
[Dependencies Pinned to a Branch](docs/core-hooks.md#dependencies-pinned-to-a-branch) names every one.

Two fixes to walking come in with the pathfinder's fork, merged as their authors offered them to the library:
seeing a block from right beside it on whichever side it is
([mineflayer-pathfinder #441](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/441), by
[Kizuno18](https://github.com/Kizuno18)), and not clicking a door that is open already
([#395](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/395), by [NikonP](https://github.com/NikonP)).

The `.patch` files in `patches/` are inherited from Mindcraft-CE. They are small changes to some of these libraries,
applied at install time, and fall under the license of the library each one patches. `patches/apply.js`, which
applies them, is this fork's own.

Two packages deep in the dependency tree are under GPL-3.0: `@nxg-org/mineflayer-util-plugin` and
`node-aabb`. They come in through `mineflayer-auto-eat`, a dependency inherited from Mindcraft-CE that lets
the bot eat. npm installs them; none of their code is in this repository, so its files stay MIT and CC0. A
bundle that ships them, such as a packaged app with its `node_modules`, falls under their terms.

`bedrock-protocol` brings in about two hundred more packages. All are under permissive licenses except two.
`mediabunny` is under MPL-2.0, a file-level copyleft: it comes in through `werift`, the WebRTC library the
Bedrock transport uses. `buffers`, an old package that states no license, comes in through the build tool
of `raknet-native`. As above, npm installs them and none of their code is in this repository.

## Ideas and Methods

No code was copied for these. They are credited because the work builds on them.

- **Ray walking through a grid of cells** follows J. Amanatides and A. Woo, *A Fast Voxel Traversal
  Algorithm for Ray Tracing* (Eurographics 1987). Used by the sight test in `src/agent/perception/sight.js`
  and the line an arrow takes in `src/agent/perception/solid_line.js`.
- **Taking ground that has not been seen for passable, and planning again as it comes into view** is the
  freespace assumption of robot navigation in unknown terrain (A. Stentz, *Optimal and Efficient Path
  Planning for Partially-Known Environments*, 1994; S. Koenig and M. Likhachev, *D\* Lite*, 2002). Used by
  the route planning in `src/agent/legs/fair_legs.js`, which searches afresh each time where those
  repair the last search.
- **Planning a long walk on a coarse map and walking it in short legs planned in full** is hierarchical
  pathfinding (A. Botea, M. Müller and J. Schaeffer, *Near Optimal Hierarchical Path-Finding*, 2004), and
  **raising the price of a step that failed, so the next plan goes round it,** is learning real-time search
  (R. Korf, *Real-Time Heuristic Search*, 1990). Planning waypoints on a map, walking one leg and planning again
  is also how the routed travel of [Cartography for Mindcraft](https://github.com/mindcraft-ce/mindcraft-ce/pull/141)
  (by milkucha) goes. Used by `src/agent/corridor/`.
- **Making a path or a bridge someone laid cheaper to walk** comes from the routed travel milkucha offered to
  Mindcraft-CE ([pull request #173](https://github.com/mindcraft-ce/mindcraft-ce/pull/173), MIT). Idea only, no
  code: the price in `src/agent/corridor/tiles.js` is this fork's own.
- **Stopping a long walk to hand the trip back to the model, with the reason** (low health or food, night far
  from the goal, a way much longer than planned, a player near) comes from the same pull request's hand-back
  in `route_travel.js`. Idea only, no code: `src/agent/corridor/hand_back.js` is this fork's own.
- **Checking that the routes and the walking agree about vines** comes from the CornBotVL fork
  [`marlucool/mindcraft-ce`](https://github.com/marlucool/mindcraft-ce) (MIT), which lists that check among its
  pathfinder fixes. Idea only, no code: the price on a climb up vines in `src/agent/legs/fair_legs.js` is
  this fork's own answer.
- **Pricing a route's landing on farmland** comes from
  [`simondoccumentmanager2-glitch/mindcraft`](https://github.com/simondoccumentmanager2-glitch/mindcraft)
  ("Yosi"), which lists it among its movement rules. Idea only, no code: the price on a step onto farmland in
  `src/agent/legs/fair_legs.js` is this fork's own.
- **No sprinting at 6 food or less** (`src/agent/fairplay/hungry_legs.js`) and **building a route's bridges out of junk rock**
  such as netherrack (`src/agent/library/route_search.js`) come from the same fork's movement rules too
  (`movement_rules.js`, commit `7caba86f`). Ideas only, no code.
- **Sparing good tools on a walk's digs** (a plain tool before an enchanted one, never a tool's last uses) comes
  from the same fork's movement rules (`movement_rules.js`). Idea only, no code: the choice in
  `src/agent/toolcare/` is this fork's own.
- **That a tunnel dug west or north steps back before each block at head height** was measured by
  [`hashtagakiaki/mindcraft`](https://github.com/hashtagakiaki/mindcraft) (its commit `9304c5c`), and **that a walk's click can
  shut what someone has just opened** was found by the CornBotVL fork above (`b9eb3468`, for trapdoors). No code of either: the
  fixes are the pathfinder's own pull requests (see "Libraries"), and `src/agent/neighbor/gates.js` is this fork's.
- **Looking at every piece mineflayer sends a chat message in, and taking out what a server kicks for** (control
  characters and `§`) come from the same fork's `src/agent/chat_safety.js`. Idea only, no code:
  `src/agent/fairplay/chat_guard.js` is this fork's own.
- **A trip that says how it may get there** (on foot only, digging, building, or any) **and a goal by x and z
  alone** come from [`Void0312Aurora/mindcraft`](https://github.com/Void0312Aurora/mindcraft) (branch
  `mct/mvp-environment`), whose runtime has walk policies and area goals. Idea only, no code:
  `src/agent/trips/` and `src/agent/library/trip_way.js` are this fork's own.
- **Recording a run's model calls for training** (a folder per run with a manifest, one line per call
  and blobs named by their hash; a record of whether each endpoint's replies may be trained on; ratings kept
  beside the run) comes from the trace recorder in
  [`mindcraft-ce/mindcraft-unleashed`](https://github.com/mindcraft-ce/mindcraft-unleashed) (MIT), and some
  field names (`callId`, `latencyMs`, `endpoints`, `reply`) are its. Ideas and names only, no
  code: `src/agent/training/` is this fork's own, and its format is its own (docs/training-traces.md).
- **The owner's notes in the Brain's prompt, tools with which it looks things up, goals with steps that can wait for
  something, and telling it how things stand in judged words** come from
  [`mindcraft-ce/mindcraft-unleashed`](https://github.com/mindcraft-ce/mindcraft-unleashed) (MIT). Ideas only, no code.
- **Telling a sound by which side of the bot it came from** (front, behind, left, right) comes from
  [`benpham3206/Agent37`](https://github.com/benpham3206/Agent37) (`bridge/sounds.js`). Used by perception's
  heard lines in `src/agent/perception/perception.js`, through a player's screen.
- **A gaze with a shape, a budget of looks per mob and a floor on how often the head turns** come from the idle
  look-around in the [`winnerspiros/mindcraft`](https://github.com/winnerspiros/mindcraft) fork
  (`src/agent/modes.js`). Used by `src/agent/fairplay/idle_look.js`.
- **Keeping what a player told the bot apart from what the bot has seen** comes from the place registry in
  the [`hashtagakiaki/mindcraft`](https://github.com/hashtagakiaki/mindcraft) fork. Used by world memory's
  things in `src/agent/memory/things.js`, which keep a thing the bot was told about apart from one it saw, and
  by its told places (`src/agent/memory/places.js`, `src/agent/memory/told.js`): a place a player gave the
  position of, kept as told until the bot sees it.
- **Never folding a told place into a seen one until it is confirmed, and not letting the model invent a
  location** come from the memory archive once in the
  [`milkucha/mindcraft-ce-topography`](https://github.com/milkucha/mindcraft-ce-topography) fork. Ideas only,
  no code: used by `src/agent/memory/told.js` and `!rememberToldPlace`, which only a player can prompt.
- **The routing head-to-head's kinds of route** (dry ground, a lake on the line, a wide bay, a mountain unseen
  and seen first, a ravine) **and its count of a trip as arrived within 5 blocks** follow the results of
  Cartography for Mindcraft by milkucha (the [`milkucha/cartography-service`](https://github.com/milkucha/cartography-service)
  map program, MIT, and its client in Mindcraft-CE). Ideas only, no code copied: `tests/live/routing_head_to_head.js`
  and its Bedrock twin run that client and that map program as they are, read from Mindcraft-CE's git history
  (`tests/helpers/cartography_client.js`) and from a checkout of the map program (`tests/helpers/cartography_service.js`)
  at run time, into folders that are not tracked. `tests/live/routing_model.js`, the same routes with a model at the
  wheel, asks its agent in the words those results asked theirs with (one sentence, from that project's README).
- **The route maps' look** (every trip of a route drawn over the land, shaded by height, with marks for how
  trips ended, and a height profile along the way) follows the result charts of Cartography for Mindcraft by
  milkucha ([`milkucha/cartography-service`](https://github.com/milkucha/cartography-service), MIT). Ideas only,
  no code: their charts' code is not published, and `tests/live/route_map.js` and `tests/helpers/route_map/`
  are written afresh.
- **Reading a long run's record for trapped spells and deaths in a loop, and flagging a run that has more of
  them than it should** follows the soak checks of the [`JQDAW/mindcraft-RotN`](https://github.com/JQDAW/mindcraft-RotN)
  fork (`test/tools/soak-invariants.mjs`, MIT). Idea only, no code: `tests/live/round_check.js` and
  `tests/helpers/round_check.js` are written afresh, over the routing head-to-head's own trip records.
- **Reading Xaero's Minimap's shared waypoint line from chat, with no model call, and its dimension from the
  waypoint set's name** come from the protection chat in the [`LarsHamb/mindcraft-ce`](https://github.com/LarsHamb/mindcraft-ce)
  fork (`npc-26.3` branch, `src/agent/library/protection_chat.js`, MIT), and **JourneyMap's pasted
  `[name:..., x:..., y:..., z:..., dim:...]` form** from the JourneyMap import in the
  [`luv2crawl/mindcraft-rip`](https://github.com/luv2crawl/mindcraft-rip) fork. The parsing is written afresh.
  Used by `src/agent/memory/waypoints.js`.
- **What the MindServer page shows and does beside chat** (goals with their progress, a live log of tool calls with
  a mark on each, a pause before a call, a test of a model before it is used, a list of what still has to be set up, a
  map drawn from what the bot remembers, speech that keeps up, one bot's page) follows the web panel and voice of
  [Mindcraft Unleashed](https://github.com/mindcraft-ce/mindcraft-unleashed) (MIT).

- **A bot that is a companion or a helper, a diary written in the background, what each player is to the bot, ideas for
  its idle time, and short orders the Brain carries out itself** come from
  [`mindcraft-ce/mindcraft-unleashed`](https://github.com/mindcraft-ce/mindcraft-unleashed) (MIT), as does leaving alone
  what is said to someone else. **A memory of its own for each inhabitant of a village, written up once a day, and never
  keeping what others say they did as the bot's own deed** come from the village in the
  [`ryantw/mindcraft-ce`](https://github.com/ryantw/mindcraft-ce) fork (`experiment/social-village` branch). Ideas only, no
  code: `src/agent/character/`, `src/agent/addressing/`, `src/agent/people/`, `src/agent/diary/`, `src/agent/wishes/` and
  `src/agent/quick_actions/` are written afresh.
- **The furnace's recipes, fuel by kind (coal and charcoal 8 items, planks and logs 1.5, Nether wood never),
  batches of a stack, a furnace in use being one with another item in it, and emptying only the bot's own
  items** come from the smelting pack in the [`akarkin1/mindcraft-fk`](https://github.com/akarkin1/mindcraft-fk)
  fork (`packs/storage/smelt_logic.js`, `smelt.js`). **Opening a furnace with a deadline, closing it whatever
  happens, counting from the slots rather than from what a call says, and matching names exactly** come from
  `library/furnace_io.js` in the [`asanrivas/mindcraft`](https://github.com/asanrivas/mindcraft) fork. **Never
  burning the product being made, making planks for fuel, and counting a smelt only once the inventory has
  risen** come from the managed smelting in the
  [`FeelsMan/mindcraft-test`](https://github.com/FeelsMan/mindcraft-test) fork (`smelting_plan.js`,
  `managed_smelting.js`). Used by `src/agent/smelting/`.
- **Sharing a big smelt between several furnaces at once, each fuelled for its share, and collecting from all
  of them** comes from `smeltItemInParallel` in the [`mateusands/mindcraft`](https://github.com/mateusands/mindcraft)
  fork (`library/skills.js`); the idea only, no code. Used by `src/agent/smelting/shares.js` and `smelt.js`.

- **Sleeping in the bot's own bed before a nearer one of somebody else's, and in one in a village last** comes from the
  home pack in the [`akarkin1/mindcraft-fk`](https://github.com/akarkin1/mindcraft-fk) fork
  (`packs/home/sleep_logic.js`, `sleep.js`, commit `ec89058`). The idea only, no code. Used by
  `src/agent/nights/own_bed.js`.
- **Not going on with the rest of a reply once a step of it failed** comes from the `GS-Rionnag/mindcraft-plus` fork
  (`src/body/steps.js`); the idea only, no code. Used by `src/agent/agents/task.js`, for what follows a walk that did not get there.
- **Handing what players say to the work under way** was also worked out in the
  [`matthjs/mindcraft-ce`](https://github.com/matthjs/mindcraft-ce) fork (`src/agent/agents/system.js`); the idea only, no code.
  Used by `src/agent/agents/hearing.js`.
- **Backing off from a creeper by sprinting, how far, and hitting a following creeper once and stepping
  back** come from the creeper procedure in the [`akarkin1/mindcraft-fk`](https://github.com/akarkin1/mindcraft-fk)
  fork (`packs/home/creeper_logic.js`). Used by the creeper reflex in `src/agent/reflexes/`.
- **Taking a creeper's hiss as the sign that its fuse is lit** comes from the defense mode of
  [`finettt/OpenPlayer`](https://github.com/finettt/OpenPlayer). Used by `src/agent/reflexes/picture.js`, which
  remembers a hiss until something settles it, by direction and distance band rather than by the mob.
- **A creeper about to explode outranks every other threat** comes from the threat ranking in the
  [`winnerspiros/mindcraft`](https://github.com/winnerspiros/mindcraft) fork. Used by `src/agent/reflexes/decide.js`.
- **A window that holds other work while a reflex acts** comes from the emergency window in the
  [`LarsHamb/mindcraft-ce`](https://github.com/LarsHamb/mindcraft-ce) fork, which also stopped its flee from
  pausing the protection from lava, fire and drowning. Used by `src/agent/action_hold.js`; the flee is fixed
  the same way in `src/agent/library/skills.js` (`avoidEnemies`).
- **Remembering where danger was met, and pricing those places into routes so that only going deeper costs
  and the bot can always walk out** come from the danger zones in the
  [`LarsHamb/mindcraft-ce`](https://github.com/LarsHamb/mindcraft-ce) fork (`library/danger.js`). Used by
  `src/agent/reflexes/danger_zones.js` and `src/agent/library/route_search.js`.
- **Never looking at an enderman's head** comes from the enderman gaze mode in the
  [`LarsHamb/mindcraft-ce`](https://github.com/LarsHamb/mindcraft-ce) fork. Used by `src/agent/reflexes/gaze.js`.
- **Keeping whether a mob can be walked to for a few seconds, and leaving alone a mob the bot gave up on**
  come from the combat work in the [`nengoxx/mindcraft`](https://github.com/nengoxx/mindcraft) fork
  (`work/combat.js`). Used by `src/agent/library/path_verdicts.js` and `src/agent/reflexes/fight_reflex.js`.
- **A stance and a reason for each threat, one owner per threat, and watching a creeper above an
  underground bot** come from the threat classifier and combat state in the
  [`casmint/mindcraft-plus`](https://github.com/casmint/mindcraft-plus) fork. Used by
  `src/agent/reflexes/mob_decide.js` and `src/agent/reflexes/claims.js`.
- **A reaction for each kind of mob, and retreating when outnumbered** come from the threat table in the
  [`JQDAW/mindcraft-RotN`](https://github.com/JQDAW/mindcraft-RotN) fork (`library/threats.js`). Used by
  `src/agent/reflexes/mob_decide.js`.
- **When to stand and fight, from measured trials, and moving away from all enemies at once** come from the
  melee trials in the [`hashtagakiaki/mindcraft`](https://github.com/hashtagakiaki/mindcraft) fork
  (`docs/melee-combat-20261022.md`). Used by `src/agent/reflexes/mob_decide.js` and `retreatFrom` in
  `src/agent/reflexes/moves.js`.
- **Stepping back while the weapon recharges, sprinting straight at a mob on the bot's own level, and
  letting go of a mob it gets no closer to** come from the melee routine and arena tests in the
  [`LarsHamb/mindcraft-ce`](https://github.com/LarsHamb/mindcraft-ce) fork (`npc-26.3` branch,
  `src/agent/library/combat.js`). **Turning to whichever mob is in reach** comes from the melee trials in the
  [`hashtagakiaki/mindcraft`](https://github.com/hashtagakiaki/mindcraft) fork. **Fighting in place, without
  following a mob out of where the fight began,** comes from the shelter defense in the
  [`JQDAW/mindcraft-RotN`](https://github.com/JQDAW/mindcraft-RotN) fork and the fight leash in the
  [`nengoxx/mindcraft`](https://github.com/nengoxx/mindcraft) fork. **Putting the weapon back in hand every
  beat, and letting go of a fight whose hits don't land** come from the shield fight in the
  [`wehos/mc-agent-neko`](https://github.com/wehos/mc-agent-neko) fork (`bots/_supervisor/skills/shieldFight.js`).
  The arena in `tests/live/fight_arena.js` follows LarsHamb's arena and hashtagakiaki's trials. Used by
  `src/agent/reflexes/melee.js` and `src/agent/reflexes/fight_reflex.js`.
- **Threat rules a player or the model sets (fight, flee or ignore for a group of mobs, a minimum health, a
  distance to flee to), applied at once by the reflex** come from the threat planner in the
  [`benpham3206/Agent37`](https://github.com/benpham3206/Agent37) project. Used by
  `src/agent/reflexes/orders.js` and `src/agent/reflexes/order_commands.js`.
- **One owner at a time of the use-item channel that a shield, eating and a bow share** comes from the shield
  guard in the [`asanrivas/mindcraft`](https://github.com/asanrivas/mindcraft) fork (`shield_guard.js`). Used by
  `src/agent/hand.js`.
- **Closing on a skeleton behind a shield, and never raising one against a witch** come from the shield fight
  in the [`wehos/mc-agent-neko`](https://github.com/wehos/mc-agent-neko) fork (`bots/_supervisor/skills/shieldFight.js`).
  Used by `src/agent/reflexes/shield.js` and `src/agent/reflexes/melee.js`.
- **Taking a bot's starting reactions to threats from its profile** comes from the instincts in the
  [`casmint/mindcraft-plus`](https://github.com/casmint/mindcraft-plus) fork. Used by the profile's
  `threat_rules` in `src/agent/reflexes/orders.js`.
- **Exploring that keeps its heading** comes from the [`KojoBarbie/mindcraft`](https://github.com/KojoBarbie/mindcraft)
  fork (`skills.explore`: a heading kept between calls); **carrying a walk on across short calls, turning by
  growing offsets instead of reversing, and stopping when the target is seen** from the
  [`hashtagakiaki/mindcraft`](https://github.com/hashtagakiaki/mindcraft) fork (`skills.exploreUntilBlock`);
  **heading for ground not yet visited** from the [`3spress0/mindcraft`](https://github.com/3spress0/mindcraft)
  fork (`navigation/exploration.js`). All three are MIT. Used by `src/agent/explore/`.
- **Good-neighbor rules that protect everything except natural ground, a list of the blocks that count as
  natural ground, a tree told by its trunk running up into grown leaves with nothing a builder would put
  against it, and enforcing them through the pathfinder's `safeToBreak` on the class** come from the
  protection rule in the [`nengoxx/mindcraft`](https://github.com/nengoxx/mindcraft) fork (`src/agent/work/protect.js`
  and `src/agent/work/data/natural_blocks.json`, MIT). The list of block names in `src/agent/library/natural_blocks.js`
  starts from that list, with the Nether and the End added; the code is written afresh. Used by
  `src/agent/neighbor/`.
- **A player letting the bot break exact protected blocks, one cell at a time and only for a short while**
  comes from the grant in the [`nengoxx/mindcraft`](https://github.com/nengoxx/mindcraft) fork's protection
  rule and the `allow_dig_once` of the [`luv2crawl/mindcraft-rip`](https://github.com/luv2crawl/mindcraft-rip)
  fork. Both are MIT; no code was copied. Used by `src/agent/neighbor/grants.js`.
- **Striking from the air to spare whoever stands in the arc of a sword's blow** comes from the swing safety in the
  [`talonwr/mindcraft`](https://github.com/talonwr/mindcraft) fork (`swing-safety/index.js`, its commit `20a468d`, MIT). No code
  was copied. Used by `src/agent/neighbor/sweep.js` and `src/agent/neighbor/enforce.js`.
- **Raising the shield by where a pillager is in loading, holding and shooting its crossbow** comes from the arrow guard in the
  [`talonwr/mindcraft`](https://github.com/talonwr/mindcraft) fork (`arrow-guard/index.js`, its commit `3275e013`, MIT). No code
  was copied. Used by `src/agent/reflexes/loaded_crossbow.js`.
- **Going for a mob that attacks a player nearby, told by the player's hurt or by a mob charging them** comes from the combat of
  the [`talonwr/mindcraft`](https://github.com/talonwr/mindcraft) fork (`friendUnderAttack` in `src/agent/combat.js`, its commit
  `4a2b283`, MIT). No code was copied. Used by `src/agent/defend_friends/` and `src/agent/reflexes/mob_decide.js`.
- **A tree that stays a tree while it is felled, and a refused dig that tells the model why and what to do
  instead** come from the protection in the [`LarsHamb/mindcraft-ce`](https://github.com/LarsHamb/mindcraft-ce)
  fork (`src/agent/library/natural_tree.js`, `protection.js`). Used by `src/agent/neighbor/trees.js` and
  `enforce.js`.
- **Checking a remembered route before setting off, and naming what blocks it** comes from the route dry scan
  in the [`akarkin1/mindcraft-fk`](https://github.com/akarkin1/mindcraft-fk) fork (`packs/routes/dry_scan.js`),
  and **a known route that never digs without saying so, and names the options** from the route memory in
  the [`luv2crawl/mindcraft-rip`](https://github.com/luv2crawl/mindcraft-rip) fork (`src/agent/route_memory.js`).
  Both are MIT. No code was copied: the check here asks memory alone. Used by `src/agent/memory/navigator.js`.
- **Shutting a pen's gate behind the bot, learned at the bot's own clicks (`activateBlock`) and a route
  handed over before it is walked** comes from the pen guard in the
  [`akarkin1/mindcraft-fk`](https://github.com/akarkin1/mindcraft-fk) fork (`areas/pen_gate.js`, MIT). No code
  was copied: here the shutting click is a step on the route itself. Used by `src/agent/neighbor/gates.js`.
- **A cached start of the prompt, with the part that changes after the history** comes from the prompt
  caching in the [`r77tchan/mindcraft`](https://github.com/r77tchan/mindcraft) fork, **a cache marker on the
  last tool** from [`appendix0/pincercraft`](https://github.com/appendix0/pincercraft), and **putting what
  never changes first** from the [`siacavazzi/mindcraft`](https://github.com/siacavazzi/mindcraft) fork
  (branch `prompt-caching-token-usage`). Used by `src/models/prompt_layout.js`, `src/models/prompt_cache.js` and the order of the legacy
  conversing prompt in `profiles/defaults/`.
- **Tending a field: a crop table with exact names, the jobs of one cell (cut, replant, sow), the best hoe by
  material, and a step cost that keeps the pathfinder from jumping or dropping onto farmland** come from the
  farming pack in the [`akarkin1/mindcraft-fk`](https://github.com/akarkin1/mindcraft-fk) fork
  (`packs/farming/crop_logic.js`, `field_logic.js`, `farming.js`). **The farmland joined to a start cell, as a
  field** comes from its open farm (`areas/open_farm.js`) and from the connected plot of `tendNearbyFarm` in the
  [`hashtagakiaki/mindcraft`](https://github.com/hashtagakiaki/mindcraft) fork. **Never matching crops by part
  of a name, and a harvest that counts only what reached the bag and stops when breaking gains nothing** come
  from `library/farming.js` in the [`asanrivas/mindcraft`](https://github.com/asanrivas/mindcraft) fork.
  **Sowing what grows beside an empty cell** comes from the farm rules in the
  [`chrisjoyce911/mindcraft`](https://github.com/chrisjoyce911/mindcraft) fork (`bot-rebuild` branch,
  `bot/src/models/farm/rules.ts`), and the game's trampling rule from its farming research note. **Bone meal
  made at a composter, from the game's table of how likely each item is to fill it**, follows the composter
  tables of the akarkin1 farming pack (`crop_logic.js`), and **using bone meal only when a player asks, as it is
  rarely worth it**, follows the chrisjoyce911 farming research note. **Going back to a field on the bot's own
  idea when its food runs low, and a try that backs off instead of repeating on a beat**, follow the food
  decisions in `library/farming.js` of the asanrivas fork. Used by `src/agent/farming/`.
- **A block search that refuses names the game doesn't know, instead of finding none of them,** comes from
  the [`hashtagakiaki/mindcraft`](https://github.com/hashtagakiaki/mindcraft) fork (its commit `4b2b836`, MIT).
  Idea only, no code: `getNearestBlocks` in `src/agent/library/world.js` skips an unknown name in a list and
  refuses only a search where no name is known, and `src/utils/mcdata.js` reads a name with the `minecraft:`
  namespace as the bare name.
- **Choosing among an item's recipes by how many times the bot can make each** comes from the same fork (its
  commit `d0a4eb4`, MIT), which looks recipes up for the whole count asked. Idea only, no code: `craftRecipe`
  in `src/agent/library/skills.js` picks the first recipe that reaches the count, or else the one that comes
  closest.
- **Climbing out of lava on the keys when no walk finds a way, and swimming for air before the bot drowns
  waiting on the model** come from the bug reports of the
  [`tomfenno/mindcraft-achievement-hunter`](https://github.com/tomfenno/mindcraft-achievement-hunter) fork
  (MIT), which found a bot burning in a lava pool and drowning under a ceiling. Ideas only, no code:
  `src/agent/reflexes/lava_escape.js` and `src/agent/reflexes/breath.js` are this fork's own. **Using a tool on
  a block from a spot it can be seen from, and digging through what stands in the way only when the bot can
  break it,** come from the same reports, of a bot that failed again and again to fill a bucket at lava with a
  wall between them. Ideas only, no code: `src/agent/library/use_on_spot.js` is this fork's own.
  Their reports of a pickaxe that broke part way through a collect and of snow blocks that stopped a walk are
  checked by live scenes in `tests/live/survival_scenarios.js` and `tests/live/legs_scenarios.js`.
- **Telling the model what each action changed in the bag, ending a job at the third failure in the same words, ranking
  failures by the jobs they ended, and look-ups of an item's uses and of the wiki with a set length** come from
  [Mindcraft Unleashed](https://github.com/mindcraft-ce/mindcraft-unleashed) (MIT). Ideas only, no code:
  `src/agent/bag_changes/`, `src/agent/failure_log/`, `src/agent/library/item_uses.js` and `src/agent/library/wiki.js`
  are this fork's own.

- **A fixed core of tools with one that finds the rest and one that runs what it found, and asking a model again, briefly
  and twice at most, after a reply that can't be used, and another model when one fails or for some of the work,
  and a warning before a usage limit is reached** come from
  [Mindcraft Unleashed](https://github.com/mindcraft-ce/mindcraft-unleashed) (MIT). Ideas only, no code:
  `src/agent/short_tools/` and `src/models/bad_reply.js` are this fork's own.
- **Working out in code whether to go back for dropped things, a shelter that counts the blocks its own digging gives,
  telling the Brain of dusk and acting when it decides nothing, putting a carried bed down, and keeping a totem, a golden
  apple and poor food for when they are needed** come from
  [Mindcraft Unleashed](https://github.com/mindcraft-ce/mindcraft-unleashed) (MIT). Ideas only, no code:
  `src/agent/death_recovery/`, `src/agent/nights/` and `src/agent/reflexes/emergency.js` are this fork's own.
- **Telling the model where a player who speaks stands, which way they look and at which block** comes from the
  [`ACaccel/mindcraft`](https://github.com/ACaccel/mindcraft) fork (`describePlayerView` in `src/agent/library/world.js`, its
  commit `a5c45984`, MIT). The idea only, no code: `src/agent/player_looks/` is this fork's own.

- **Turning any block by hand, not stairs alone, and reading it back once it is placed** comes from the
  [`ACaccel/mindcraft`](https://github.com/ACaccel/mindcraft) fork (its commit `b2643d70`, MIT). No code was copied:
  `src/agent/library/turned_blocks.js` works out the side and the look for each kind of block. The same commit led to
  `fillBlocks` keeping a block's states by hand.
- **A building plan kept on disk, built a stretch at a time and taken up again from what stands there, with what is
  missing told** comes from `blueprint.js` in the [`matthjs/mindcraft-ce`](https://github.com/matthjs/mindcraft-ce) fork
  (its commit `b1b4c157`, MIT). **An order in which every block has something to hold it, and finding the ones that never
  would before anything is built,** comes from `site-validation.js` in the [`Tvorimo/mindcraft`](https://github.com/Tvorimo/mindcraft)
  fork (its commit `42147a7d`, MIT). The ideas only, no code: `src/agent/build_plans/` is this fork's own.
- **Searching the bot's own saved conversations by words, with what was said right before and after, no model and no
  embeddings,** comes from `src/agent/memory/archive.js` in the [`ACaccel/mindcraft`](https://github.com/ACaccel/mindcraft)
  fork (at its commit `36d693ad`, MIT). The idea only, no code: `src/agent/past_talk/` is this fork's own.

## What This Fork Added

These files are this fork's own work, under CC0 1.0. Source files among them say so in their first line
(`SPDX-License-Identifier: CC0-1.0`).

- `src/agent/fairplay/` (all files)
- `src/agent/perception/` (all files)
- `src/agent/legs/` (all files)
- `src/agent/memory/` (all files)
- `src/agent/scope/` (all files)
- `src/agent/told_once/` (all files)
- `src/agent/storage/` (all files but `keep_plan.js`, which is MIT: see above)
- `src/agent/stash/` (all files)
- `src/agent/edition/` (all files)
- `src/agent/bedrock/` (all files)
- `src/agent/reflexes/` (all files)
- `src/agent/smelting/` (all files)
- `src/agent/neighbor/` (all files)
- `src/agent/explore/` (all files)
- `src/agent/recovery/` (all files)
- `src/agent/toolcare/` (all files)
- `src/agent/trips/` (all files)
- `src/agent/live_log/` (all files), `src/agent/page/` (all files), `src/agent/commands/tool_call.js`, `src/utils/secrets.js`, `src/mindcraft/bot_logs.js`, `src/mindcraft/setup_check.js`,
  `src/mindcraft/try_models.js`, `src/mindcraft/terminal.js`, `src/models/model_test.js`, `src/process/model_test.js`
- `src/agent/situation/` (all files)
- `src/agent/brain_lookups/` (all files)
- `src/agent/goal_keeping/` (all files)
- `src/agent/owner_notes/` (all files)
- `src/agent/failure_log/` (all files)
- `src/agent/run_log/` (all files)
- `src/agent/bag_changes/` (all files)
- `src/agent/short_tools/` (all files)
- `src/agent/budget/` (all files)
- `src/agent/nights/` (all files)
- `src/agent/library/bed_choice.js`
- `src/agent/library/bed_room.js`
- `src/agent/library/lie_down.js`
- `src/agent/locator/` (all files)
- `src/agent/player_looks/` (all files)
- `src/agent/hand_overs/` (all files)
- `src/agent/safety_back/` (all files)
- `src/agent/defend_friends/` (all files)
- `src/agent/death_recovery/` (all files)
- `src/agent/character/` (all files)
- `src/agent/addressing/` (all files)
- `src/agent/teamwork/` (all files), `src/agent/server_talk.js`, `src/mindcraft/teams.js`
- `src/agent/people/` (all files)
- `src/agent/agents/mind_tool.js`
- `src/utils/days.js`, `src/utils/order_verbs.js`, `src/utils/names.js`, `src/mindcraft/how_near.js`,
  `src/utils/telling_words.js`, `src/utils/likes.js`, `src/utils/item_names.js`, `src/utils/armor_pickup.js`, `tests/armor_pickup.test.js`, `tests/eat_to_heal.test.js`, `src/mindcraft/projects/` (all files), `src/mindcraft/shared_chests.js`, `src/agent/projects/` (all files)
- `src/agent/diary/` (all files)
- `src/agent/wishes/` (all files)
- `src/agent/quick_actions/` (all files)
- `src/agent/training/` (all files)
- `src/agent/vision/index.js` and `src/agent/vision/points.js` (the rest of `src/agent/vision/` is MIT, `commands.js` holding Mindcraft-CE's `!lookAtPlayer` and `!lookAtPosition` moved there from `src/agent/commands/actions.js`)
- `src/agent/browser_view/` (all files)
- `src/agent/self_prompting/` (all files but `commands.js`, Mindcraft-CE's `!goal` and `!endGoal` moved there from `src/agent/commands/actions.js`, which is MIT)
- `src/agent/tick_reflexes/` (all files but `reflexes.js`, Mindcraft-CE's file of that name moved there from `src/agent/`, which is MIT), `src/utils/bot_watches.js`
- `src/agent/corridor/` (all files)
- `src/agent/framework/` (all files), `src/agent/modules.js`, `src/agent/points.js`, `src/agent/home.js`, `src/agent/agents/asked.js`, `src/agent/agents/deaths.js`, `src/agent/agents/failed_jobs.js`, `src/agent/agents/hearing.js`, `src/agent/agents/job_limits.js`, `src/agent/agents/points.js`, `src/agent/agents/wakes.js`, `src/agent/topography/points.js`, `src/agent/topography/chunk_source.js`, `src/agent/body/` (all files), `src/agent/action/` (all files), `src/agent/turn/` (all files), `src/agent/tick/` (all files), `src/agent/commands/points.js`, `src/models/points.js`, `src/models/model_call.js`, `src/models/openai_responses.js`, `src/utils/facts.js`
- `src/agent/build_plans/` (all files)
- `schematics/` (all files: the house to try it with is built from a plan of our own)
- `src/agent/past_talk/` (all files)
- `src/agent/farming/` (all files but `visit_order.js`, which is MIT: see "Code Ported From Other Forks")
- `src/agent/library/hit_reach.js`, `src/agent/library/door_steps.js`, `src/agent/library/printed.js`, `src/agent/library/points.js`, `src/agent/library/where.js`, `src/agent/library/had.js`, `src/agent/library/health.js`, `src/agent/library/how_long.js`, `src/agent/library/world_queries.js`, `src/agent/library/travel_guide.js`, `src/agent/library/attack_reach.js`,
  `src/agent/library/look_first.js`, `src/agent/library/path_verdicts.js`,
  `src/agent/library/route_search.js`, `src/agent/library/search_look.js`, `src/agent/library/sheep.js`, `src/agent/library/bag_room.js`, `src/agent/library/dig_tool.js`, `src/agent/library/left_alone.js`, `src/agent/library/mob_rule.js`, `src/agent/library/wiki.js`, `src/agent/library/furnace_recipes.js`, `src/agent/library/item_uses.js`, `src/agent/library/chest_rule.js`,
  `src/agent/library/drop_look.js`, `src/agent/library/follow_way.js`, `src/agent/library/lately.js`,
  `src/agent/library/place_clear.js`, `src/agent/library/place_in_hand.js`, `src/agent/library/last_resort.js`, `src/agent/library/trip_way.js`, `src/agent/library/use_on_spot.js`, `src/agent/library/fill_order.js`,
  `src/agent/library/turned_blocks.js`, `src/agent/action_hold.js`, `src/agent/bot_talk.js`, `src/agent/live_settings.js`, `src/agent/live_secrets.js`, `src/models/renew_prompter.js`, `src/models/argument_tags.js`, `src/agent/library/alive.js`, `src/agent/loop_guard.js`, `src/agent/vision/viewer_packages.js`, `src/models/bad_reply.js`, `src/models/too_long.js`, `src/models/prompt_cache.js`, `src/models/prompt_layout.js`, `src/models/deepinfra.js`, `src/models/thinking.js`,
  `src/agent/library/brittle_ice.js`, `src/agent/library/icicles.js`, `src/agent/library/icicle_falls.js`, `src/agent/library/natural_blocks.js`, `src/agent/library/no_ground.js`, `src/mindcraft/edition_settings.js`,
  `src/mindcraft/server_version.js`, `src/process/exit_codes.js`, `src/mindcraft/settings_change.js`, `src/mindcraft/public/panels.js`, `src/mindcraft/public/panels_map.js`, `src/mindcraft/public/panels_route.js`, `src/mindcraft/public/panels_setup.js`, `src/mindcraft/public/panels_projects.js`, `src/mindcraft/public/panels.css`, `src/mindcraft/public/bot_page.js`, `src/mindcraft/public/bot_page.css`, `src/mindcraft/public/settings_sections.js`, `src/mindcraft/public/settings_sections.css`
- `.github/release_notes.js`, `.github/workflows/release.yml`, `tests/release_notes.test.js`, `tests/tracked_paths.test.js`, `tests/vllm_key.test.js`, `tests/provider_params.test.js`, `tests/openai_reasoning.test.js`, `tests/openai_responses.test.js`, `tests/gym_report.test.js`, `tests/icicle_falls.test.js`, `tests/route_search.test.js`
- `patches/apply.js`
- `tests/fairplay/*.test.js`, `tests/perception/*.test.js`, `tests/legs/*.test.js`, `tests/memory/*.test.js`, `tests/scope/*.test.js`, `tests/framework/*.test.js`, `tests/build_plans/*.test.js`, `tests/past_talk/*.test.js`, `tests/body/*.test.js`, `tests/action/*.test.js`, `tests/turn/*.test.js`, `tests/bag_changes/*.test.js`, `tests/failure_log/*.test.js`, `tests/run_log/*.test.js`, `tests/page/*.test.js`, `tests/live_log/*.test.js`, `tests/training/*.test.js`, `tests/storage/*.test.js` (but `tests/storage/storage_keep_plan.test.js`, which is MIT), `tests/reflexes/*.test.js`, `tests/neighbor/*.test.js`, `tests/explore/*.test.js`, `tests/farming/*.test.js`, `tests/recovery/*.test.js`, `tests/toolcare/*.test.js`, `tests/trips/*.test.js`, `tests/short_tools/*.test.js`, `tests/budget/*.test.js`, `tests/corridor/*.test.js`, `tests/self_prompting/*.test.js`, `tests/smelting/*.test.js`, `tests/edition/edition.test.js`, `tests/edition/edition_metadata_lint.test.js`, `tests/edition/edition_food_lint.test.js`,
  `tests/world_queries.test.js`, `tests/world_free_space.test.js`, `tests/world_unknown_block.test.js`, `tests/model_points.test.js`, `tests/agent_facts.test.js`,
  `tests/waiting_look.test.js`, `tests/skills_missing_player.test.js`, `tests/skills_chest_kinds.test.js`, `tests/skin_command.test.js`, `tests/command_blacklist.test.js`,
  `tests/command_register.test.js`, `tests/live_jar_cache.test.js`, `tests/live_test_worlds.test.js`, `tests/live_seeded_land_lock.test.js`, `tests/bag_room.test.js`, `tests/collect_left_alone.test.js`, `tests/search_last_seen.test.js`, `tests/search_remembers.test.js`, `tests/sheep_colors.test.js`, `tests/goto_path_search.test.js`, `tests/clear_path_search.test.js`,
  `tests/pathfinder_diagonal_corners.test.js`, `tests/pathfinder_dig_what_holds_it.test.js`, `tests/pathfinder_digs_afloat.test.js`, `tests/pathfinder_first_step_kept.test.js`, `tests/pathfinder_reserved_blocks.test.js`, `tests/pathfinder_look_from_beside.test.js`, `tests/pathfinder_junk_blocks.test.js`, `tests/pathfinder_gate_opened_on_the_way.test.js`, `tests/pathfinder_hatch_climb.test.js`, `tests/pathfinder_reflex_hold.test.js`, `tests/game_data_shears.test.js`,
  `tests/pickup_items_from_beside.test.js`, `tests/action_error_privacy.test.js`,
  `tests/action_error_message.test.js`, `tests/action_stop_race.test.js`, `tests/action_stop_reason.test.js`, `tests/consume.test.js`, `tests/action_deadline.test.js`, `tests/loop_guard.test.js`, `tests/position_throttle.test.js`,
  `tests/door_types.test.js`, `tests/door_walk.test.js`, `tests/door_search.test.js`, `tests/hunting_babies.test.js`, `tests/idle_staring_babies.test.js`, `tests/baby_villagers.test.js`,
  `tests/villager_profession.test.js`, `tests/villagers_edition.test.js`,
  `tests/craft_table_placement.test.js`, `tests/craft_no_recipe.test.js`, `tests/place_block_failure.test.js`, `tests/place_block_turned.test.js`,
  `tests/place_block_cheat.test.js`, `tests/till_and_sow_cheat.test.js`, `tests/till_and_sow_survival.test.js`, `tests/collect_ripe_crops.test.js`, `tests/collect_without_collision.test.js`,
  `tests/collect_plant_base.test.js`, `tests/collect_dig_in_view.test.js`, `tests/chat_pieces.test.js`,
  `tests/inventory_counts_armor.test.js`, `tests/novita_retry.test.js`, `tests/deepinfra_provider.test.js`, `tests/thinking.test.js`, `tests/deepseek_thinking.test.js`,
  `tests/create_agent_failure.test.js`, `tests/attack_input.test.js`,
  `tests/attack_lost_sight.test.js`, `tests/attack_player_name.test.js`, `tests/attack_reach.test.js`, `tests/bedrock/*.test.js`,
  `tests/defend_self_creeper.test.js`, `tests/avoid_enemies_creeper.test.js`, `tests/avoid_enemies_self_preservation.test.js`,
  `tests/tool_docs_once.test.js`, `tests/own_commands_in_prompt.test.js`, `tests/system_notes_in_place.test.js`,
  `tests/claude_text_requests.test.js`, `tests/claude_tool_requests.test.js`, `tests/prompt_caching.test.js`, `tests/usage_cache_writes.test.js`,
  `tests/conversing_prompt_order.test.js`, `tests/prompt_caching_text.test.js`, `tests/prompt_layout.test.js`, `tests/turned_blocks.test.js`, `tests/fill_states.test.js`, `tests/clear_box.test.js`, `tests/goto_dig_check.test.js`, `tests/goto_told_to_stop.test.js`,
  `tests/route_map.test.js`, `tests/test_servers.test.js`, `tests/fleet_plan.test.js`, `tests/cave_routes.test.js`,
  `tests/round_check.test.js`, `tests/first_texts.test.js`, `tests/temp_dir_lint.test.js`, `tests/temp_dir_signal.test.js`, `tests/place_in_hand.test.js`, `tests/world_free_space_raw.test.js`, `tests/release_baseline.test.js`, `tests/world_block_names.test.js`, `tests/craft_equip_armor.test.js`,
  `tests/craft_recipe_choice.test.js`, `tests/dig_down_staircase_steps.test.js`, `tests/door_stuck_helper.test.js`, `tests/bed_stop.test.js`,
  `tests/world_free_space_body.test.js`, `tests/place_block_step_back.test.js`,
  `tests/bed_occupied.test.js`, `tests/goto_walk_result.test.js`, `tests/bed_choice.test.js`, `tests/place_block_bed.test.js`, `tests/lie_down.test.js`, `tests/chest_counts.test.js`, `tests/craft_closest_recipe.test.js`,
  `tests/follow_player_missing.test.js`, `tests/player_name_case.test.js`,
  `tests/place_block_clickable.test.js`, `tests/use_on_spot.test.js`, `tests/patch_apply.test.js`, `tests/model_map.test.js`, `tests/viewer_packages.test.js`, `tests/alive.test.js`, `tests/fill_order.test.js`, `tests/modes_per_agent.test.js`,
  `tests/agent_watchdog.test.js`, `tests/attribution.test.js`, `tests/brittle_ice.test.js`, `tests/collect_liquid.test.js`,
  `tests/conversation_between_bots.test.js`, `tests/craft_interrupt_result.test.js`, `tests/craft_table_out_of_reach.test.js`, `tests/craft_full_inventory.test.js`,
  `tests/disconnection_reason.test.js`, `tests/edition_settings.test.js`, `tests/settings_change.test.js`, `tests/live_settings.test.js`, `tests/live_secrets.test.js`, `tests/mindserver_live_settings.test.js`, `tests/settings_dialog_apply.test.js`, `tests/profile_form_values.test.js`, `tests/profiles_start.test.js`, `tests/action_between.test.js`, `tests/tool_call_defaults.test.js`, `tests/give_to_player.test.js`, `tests/goto_position_teleport.test.js`,
  `tests/gpt_stop_sequence.test.js`, `tests/hostile_mobs.test.js`, `tests/ice_watch.test.js`, `tests/keep_movements.test.js`,
  `tests/mode_narration.test.js`, `tests/mode_timeout_reprompt.test.js`, `tests/modes_while_dead.test.js`, `tests/no_ground.test.js`,
  `tests/ollama_thinking.test.js`, `tests/pickup_unreachable_items.test.js`, `tests/place_block_reach.test.js`, `tests/place_clear.test.js`,
  `tests/restrict_to_inventory_setting.test.js`, `tests/run_command_replies.test.js`, `tests/server_refused.test.js`,
  `tests/sessions_set_aside_kept.test.js`, `tests/settings_defaults.test.js`, `tests/skill_docs_internal_helpers.test.js`, `tests/slow_core.test.js`,
  `tests/smelt_furnace_in_use.test.js`, `tests/smelt_furnace_placement.test.js`, `tests/step_repeat.test.js`, `tests/tick_reflexes_keys_away.test.js`,
  `tests/speech.test.js`, `tests/true_results.test.js`, `tests/thrown_away.test.js`, `tests/bot_talk.test.js`, `tests/command_in_words.test.js`,
  `tests/failed_commands.test.js`, `tests/after_a_failed_walk.test.js`, `tests/heard_at_work.test.js`, `tests/heard_while_gathering.test.js`,
  `tests/speech.test.js`, `tests/mindserver_origin.test.js`, `tests/server_away.test.js`, `tests/server_looked_for_again.test.js`,
  `tests/window_late_close.test.js`, `tests/window_open_wait.test.js`, `tests/defend_self_chase.test.js`, `tests/fleet_absent_machines.test.js`, `tests/item_uses.test.js`,
  `tests/search_wiki.test.js`, `tests/code_agent_retry.test.js`, `tests/model_prompt_points.test.js`,
  `tests/brain_wakes.test.js`, `tests/usage_unfinished_requests.test.js`, `tests/vision_failed_reply.test.js`,
  `tests/a_failed_request.test.js`, `tests/too_long.test.js`, `tests/broken_arguments.test.js`, `tests/hand_after_death.test.js`, `tests/health_shown.test.js`, `tests/history_lost_memory.test.js`, `tests/own_meals.test.js`, `tests/usage_of_every_request.test.js`,
  `tests/openrouter_claude_cache.test.js`, `tests/other_models.test.js`, `tests/bad_reply.test.js`, `tests/own_death.test.js`,
  `tests/torch_in_caves.test.js`, `tests/villager_listing.test.js`, `tests/nearby_bots.test.js`, `tests/vision/vision_module.test.js`, `tests/agents/` (all files), `tests/browser_view/*.test.js`, `tests/nights/` (all files), `tests/locator/` (all files), `tests/player_looks/` (all files), `tests/hand_overs/` (all files), `tests/stash/` (all files), `tests/safety_back/` (all files), `tests/defend_friends/` (all files), `tests/told_once/` (all files), `tests/death_recovery/` (all files), `tests/player_out_of_view.test.js`, `tests/quick_actions/` (all files), `tests/wishes/` (all files), `tests/projects/` (all files), `tests/likes.test.js`, `tests/edition/item_names.test.js`, `tests/replay_when.test.js`, `tests/days.test.js`, `tests/prompt_aside.test.js`, `tests/diary/` (all files), `tests/people/` (all files), `tests/addressing/` (all files), `tests/teamwork/` (all files), `tests/helpers/team.js`, `tests/character/` (all files), `tests/situation/` (all files), `tests/brain_lookups/` (all files), `tests/goal_keeping/` (all files), `tests/owner_notes/` (all files), `tests/walk_limits_lint.test.js`,
- `tests/live/live_settings_scenarios.js`, `tests/helpers/fixture_world.js`, `tests/helpers/under_fair_play.js`, `tests/helpers/temp_dir.js`, `tests/helpers/first_texts.js`, `tests/helpers/fake_chest_bot.js`, `tests/helpers/local_imports.js`, `tests/helpers/server_jar_cache.js`,
  `tests/helpers/walker_bot.js`, `tests/helpers/tool_bag.js`, `tests/helpers/news.js`, `tests/helpers/goals_at_work.js`, `tests/helpers/whole_module_agent.js`, `tests/helpers/game_version.js`, `tests/helpers/game_data.js`, `tests/helpers/bedrock_libraries.js`,
  `tests/helpers/named_cells.js`, `tests/helpers/test_worlds.js`, `tests/helpers/live_view.js`, `tests/helpers/fake_furnace.js`,
  `tests/helpers/seeded_land.js`, `tests/helpers/cartography_service.js`, `tests/helpers/cartography_client.js`,
  `tests/helpers/loaded_feed.js`, `tests/helpers/bedrock_server.js`, `tests/helpers/test_servers.js`, `tests/helpers/fleet_plan.js`, `tests/helpers/cave_routes.js`, `tests/helpers/route_map/` (all files),
  `tests/helpers/round_check.js`, `tests/helpers/route_results.js`, `tests/helpers/release_baseline.js`, `tests/helpers/release_records.js`, `tests/release_records.test.js`, `tests/helpers/command_watch.js`, `tests/helpers/console_questions.js`, `tests/console_questions.test.js`, `tests/helpers/gym_report.js`, `tests/helpers/whole_agent.js`, `tests/helpers/long_play.js`, `tests/helpers/play_world.js`, `tests/long_play.test.js`, `tests/helpers/slots.js`, `tests/helpers/modes.js`, `tests/helpers/attach.js`, `tests/helpers/actions.js`, `tests/helpers/wiring_trace_preload.mjs`,
  `tests/helpers/viewer_packages.js`, `tests/helpers/schematic_files.js`, `tests/helpers/small_client.js`, `tests/helpers/view_page.js`, `tests/helpers/tick_reflexes.js`, `tests/helpers/turn.js`,
  `tests/helpers/fair_play_at_start.js`, `tests/helpers/ice_watch.js`, `tests/helpers/landed_bot.js`, `tests/helpers/bedrock_walker.js`, `tests/helpers/slow_core.js`,
  `tests/helpers/step_repeat.js`, `tests/helpers/legs.js`, `tests/helpers/talking_agents.js`, `tests/helpers/vision.js`,
  `tests/helpers/model_stub.js`,
  `tests/helpers/panels.js`, `tests/helpers/page_server.js`, `tests/helpers/brain_at_work.js`, `tests/helpers/project_crew.js`
- `tests/run.js`
- `tests/live/fairplay_*.js`, `tests/live/browser_view_scenarios.js`, `tests/live/prompt_cache_check.js`, `tests/live/memory_scenarios.js`, `tests/live/sights_scenarios.js`, `tests/live/navigator_scenarios.js`,
  `tests/live/storage_scenarios.js`, `tests/live/stow_scenarios.js`, `tests/live/stash_scenarios.js`, `tests/live/storage_agent_scenarios.js`, `tests/live/farming_scenarios.js`, `tests/live/building_scenarios.js`, `tests/live/travel_scenarios.js`, `tests/live/turning_scenarios.js`,
  `tests/live/legs_scenarios.js`, `tests/live/sprint_probe.js`, `tests/live/mob_count_probe.js`, `tests/live/hazard_scenarios.js`, `tests/live/lava_scenarios.js`, `tests/live/villager_scenarios.js`, `tests/live/smoke_scenarios.js`, `tests/live/skills_scenarios.js`, `tests/live/look_first_scenarios.js`, `tests/live/crafting_scenarios.js`, `tests/live/neighbor_scenarios.js`, `tests/live/narrow_view_scenarios.js`, `tests/live/threat_scenarios.js`, `tests/live/mob_scenarios.js`, `tests/live/danger_scenarios.js`, `tests/live/combat_scenarios.js`, `tests/live/explore_scenarios.js`, `tests/live/locator_scenarios.js`, `tests/live/fight_arena.js`, `tests/live/arena_meter.js`, `tests/live/routing_head_to_head.js`, `tests/live/routing_model.js`, `tests/live/routing_meter.js`, `tests/live/routing_scout.js`, `tests/live/cave_scout.js`, `tests/live/fleet.js`, `tests/live/fleet.example.json`, `tests/live/routing_replay.js`, `tests/live/route_map.js`, `tests/live/live_suites.js`, `tests/live/stage.js`, `tests/live/smelting_scenarios.js`, `tests/live/survival_scenarios.js`, `tests/live/bedrock_*.js`,
  `tests/live/wiring_trace.js`,
  `tests/live/bedrock-server/` (all files), `tests/live/perception_bench_results/` (all files), `tests/live/round_check.js`,
  `tests/live/route_results/` (all files), `tests/live/gym.js`, `tests/live/gym/` (all files),
  `tests/live/night_field.js`, `tests/live/night_scenarios.js`, `tests/live/bed_scenarios.js`, `tests/live/bedtime_scenarios.js`, `tests/live/server_away_scenarios.js`,
  `tests/live/page_scenarios.js`,
  `tests/live/companion_scenarios.js`, `tests/live/long_play.js`, `tests/live/run_log_scenarios.js`, `tests/live/play_world_scenarios.js`, `tests/live/order_scenarios.js`, `tests/live/project_scenarios.js`, `tests/live/crew_scenarios.js`, `tests/live/crew_nights.js`, `tests/live/team_scenarios.js`, `tests/live/shared_chests_scenarios.js`, `tests/live/conversation_scenarios.js`, `tests/live/edge_scenarios.js`, `tests/live/pit_scenarios.js`, `tests/live/ravine_scenarios.js`
- `docs/fair-play.md`, `docs/perception.md`, `docs/route-planning.md`, `docs/world-memory.md`, `docs/chest-sorting.md`, `docs/threat-reflexes.md`, `docs/good-neighbor.md`, `docs/explore.md`, `docs/finding-players.md`, `docs/storing-valuables.md`, `docs/shared-projects.md`, `docs/farming.md`, `docs/building-plans.md`, `docs/past-talk.md`, `docs/stuck-recovery.md`, `docs/edition-seam.md`, `docs/core-hooks.md`, `docs/bedrock.md`,
  `docs/upstream.md`, `docs/library-forks.md`, `docs/prompt-caching.md`, `docs/framework.md`, `docs/training-traces.md`, `docs/gym.md`, `docs/run-reports.md`, `docs/brain.md`
- `README.md`, `CHANGELOG.md`, `CHANGELOG-bedrock.md`, `CHANGELOG-framework.md`, `AGENTS.md`, `CLAUDE.md`, and this file

Mindcraft-CE's guides in `docs/` (listed in `docs/README.md`) stay under MIT; `docs/getting-started.md`,
`docs/configuration.md` and `docs/FAQ.md` name this fork's game versions.

## CC0 Files That Came With Mindcraft-CE

Written for Mindcraft-CE by [@marlucool](https://github.com/marlucool), who marked them CC0 there. They are not this
fork's work, and the mark stays as it came.

- `src/models/gpt_utils.js`, `tests/agent_fire_and_forget.test.js`, `tests/code_agent_cancellation.test.js`,
  `tests/craftable_output.test.js`, `tests/door_interruption.test.js`, `tests/executor_cancellation.test.js`,
  `tests/gpt_qwen_compat.test.js`, `tests/mode_execution_finally.test.js`, `tests/move_away_contract.test.js`,
  `tests/nonlethal_attack_result.test.js`, `tests/openrouter_context_retry.test.js`,
  `tests/pickup_result_truthfulness.test.js`, `tests/prompt_log_lazy.test.js`,
  `tests/skill_progress_watchdog.test.js`, `tests/underwater_recovery.test.js`,
  `tests/vision_abort_signal.test.js`, `tests/world_block_search_limits.test.js`

## Keeping This File True

- A new file written for this fork starts with `SPDX-License-Identifier: CC0-1.0` and is added to the list
  above.
- Code brought in from another project keeps that project's license. Check that the license allows it
  before copying, keep its notice with the code, and add a row here naming the project, the files and the
  license.
- An idea taken from someone else's work, with no code copied, gets a line under "Ideas and Methods".
- No strong copyleft. Code under GPL-2.0, GPL-3.0 or AGPL-3.0 is never copied or closely ported here, so that
  this repository stays MIT and CC0. Code is copied only from permissive licenses (MIT, BSD, ISC,
  Apache-2.0, CC0, Unlicense). A new direct dependency is checked the same way and gets a row under
  "Libraries".
