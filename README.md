# Mindcraft-CE: Fair-Play Integration Fork

An LLM-driven Minecraft player that plays by the rules a person does. It knows only what it could see,
hear or remember, reaches only as far as an arm does, and never runs a command.

This is an **integration fork** of [Mindcraft-CE](https://github.com/mindcraft-ce/mindcraft-ce), built on
its `develop` branch. Mindcraft-CE stays the core. This fork adds its own modules around it and keeps
its edits to the core small, so upstream updates stay easy to merge and pieces of this work stay easy to
offer back.

**Every feature is a module.** Fair play, world memory, the reflexes, the chores: each plugs into a small kernel, at
points made for it in the agent's loops, and is turned on by its own setting. A module of your own can stand at the
same points, without editing the agent ([docs/framework.md](docs/framework.md)). Mindcraft-CE has taken this kernel
too, so a module written for one is close to one for the other.

**It plays Minecraft Java Edition, currently 26.4, and Bedrock Edition, currently 1.26.70.** Both
run from the same code and the same libraries: forks of them that carry the Java and Bedrock work not released
yet. It starts a Java bot by default; set `minecraft_edition` to `"bedrock"` in `settings.js` and it plays
Bedrock. Bedrock support is experimental; [docs/bedrock.md](docs/bedrock.md)
says what works, what doesn't and how to try it.

> [!CAUTION]
> Do not connect this bot to public servers with coding enabled. With `allow_insecure_coding` on, a model
> writes code that runs on your computer. Code writing is off by default.

## At a Glance

| | |
|---|---|
| **What it is** | Mindcraft-CE's agent (native tool calling, optional Brain, Task and RP agents) with fair play added |
| **Fair play** | On by default. One setting, `fair_play: "off"`, gives stock Mindcraft-CE behavior back |
| **World memory** | On by default, with fair play on or off; it records only what was in view either way. `world_memory: false` turns it off |
| **Chest sorting** | On by default. The bot tidies only chests it was approved to sort. `chest_sorting: false` turns it off |
| **Putting away and fetching** | On by default with chest sorting. "Put your things away", "get me some iron" and "bring me 10 iron": the bot uses its own and shared chests, and a player's when a player asks. `store_and_fetch: false` turns it off |
| **Shared chests** | Off by default. Bots that play together use each other's chests, those each put down itself ([how](docs/chest-sorting.md#chests-of-bots-that-play-together)). A player's chest is never shared this way. `share_chests: true` turns it on |
| **Storing valuables** | On by default with putting away. Between two jobs the bot puts diamonds, a pile of iron or gold and the like away by itself, in a chest at home or in one camp chest far from it, and leaves for a trip with only what it needs. With a player it asks first ([how](docs/storing-valuables.md)). `stash_valuables: false` turns it off |
| **Smelting** | On by default. The bot loads a free furnace with the fuel it needs, shuts it and comes back for what is done, as a player does, or loads it and goes off to do something else (`!loadFurnace`, `!collectFurnace`). A big smelt is shared between several furnaces, and ores and food go to a blast furnace or smoker. `smelting: false` keeps Mindcraft-CE's own |
| **Good neighbor** | On by default. The bot doesn't break what other players built: what isn't natural ground, what it saw someone put up, and logs that aren't part of a tree. It doesn't attack other players or animals that are plainly someone's (named, tamed, on a lead, fenced in, or young), keeps lava, fire and TNT away from both, and on its own idea takes only from chests that are its to use. A player says yes in chat (`!allowBreak x y z`, `!allowHunt cow 2`), and marks a place where nothing is broken with `!protectArea <name> <radius>`. Each rule has its own switch under `good_neighbor` |
| **Farming** | On by default. The bot tends a field: cuts what it sees is ripe, picks the melons and pumpkins beside their stems, replants, sows, never tramples the farmland, and leaves other people's fields alone unless asked. It also makes fields, tilling wet, free ground with a hoe, and takes the harvest to a chest by the field that is for it. Asked, it makes bone meal at a composter and ripens young crops with it. Idle, it goes back to its own fields when it remembers them mostly ripe. `farming: false` turns it off |
| **Building from a plan** | On by default. The model writes a building down once, as a few boxes of blocks, and is told what it takes. The bot builds it a layer at a time, says what it is short of, and goes on where it was after a fight, a night or a restart. Put a building you saved in the game into the `schematics` folder, and it builds that. Or ask it to save one that stands in the world, to build it again elsewhere or to mend it ([how](docs/building-plans.md)). `build_plans: false` turns it off |
| **Threat reflexes** | On by default. The bot backs off from a creeper about to explode, gets away from other mobs when it should, and remembers where it met danger to walk round it. A player can give it standing orders (fight zombies, run from spiders), which it follows at once from then on. `threat_reflexes: false` turns it off |
| **Stuck recovery** | On by default. A walk that isn't getting anywhere tries the next thing instead of the same thing: it looks round, backs out and goes round, digs its way out through plain rock by hand when it is shut in with no pickaxe, and then says where it is stuck and what would help. `stuck_recovery: false` turns it off |
| **Nights** | On by default. `!shelter` shuts the bot in until morning (a pocket in a hillside, a pit with a lid, or walls), with nothing in its hands if need be, and `!goToBed` takes the bot's own bed first, also uses one it carries, and takes the bot's own bed along in the morning. A bot that decides for itself is told by day that it has no bed. With a bed in its bag or near by it is in it as the night falls, by itself. With none, in the open, the Brain is asked once what to do, and when nobody decides, the bot shelters by itself ([how](docs/nights-and-deaths.md)). `sleep_by_itself: false` leaves going to bed to the model, and `nights: false` turns all of it off |
| **Safety comes back** | On by default. A mode that keeps the bot alive, switched off by the model for a job, is on again when the job is done, when the bot dies, or after 5 minutes. What a player switches stays ([how](docs/threat-reflexes.md#when-the-model-turns-one-off)). `safety_back: false` leaves it off |
| **Stands up for you** | On by default, for a companion or a helper. A mob it sees go for a player is taken on when its gear and health are up to it ([how](docs/companions.md#standing-up-for-people)). `defend_friends: false` leaves others' fights to them |
| **Deaths** | On by default. Back from a death, the model is told what was lost and where, how long fetching it takes, and what speaks against it: that it would be gone first, or that a mob killed the bot there and it is night ([how](docs/nights-and-deaths.md)). `death_recovery: false` leaves it to find out by itself |
| **Tool care** | On by default. The bot digs with a plain tool before an enchanted one and a stone one before an iron one, where they do, and never with a tool's last few uses. On stairs down it makes its next stone pickaxe from what it carries ([how](docs/tool-care.md)). `tool_care: false` turns it off |
| **Trips** | On by default. `!goToXZ` goes to a place by x and z alone, and it and `!goToXYZ` say how a trip may get there: on foot only, digging, building, or any ([how](docs/trips.md)). `trips: false` leaves them out |
| **The Brain's goals** | On by default, used in Brain mode. A goal has steps and notes and can wait for a player, an item, night or some minutes; one the bag fulfils is closed by itself. The Brain can look up what the bot knows before it hands out a job, and models are told when the bag is nearly full, food is short or night is near ([how](docs/brain.md)). `goal_keeping`, `brain_lookups` and `situation` turn each off |
| **Owner's notes** | On by default. What you write in `bots/notes/` is part of what the bot goes by, for every server or one ([how](docs/brain.md)). `owner_notes: false` leaves the notes out |
| **Bag changes** | On by default. Under an action's result the model reads what it changed in the bag, such as `[Bag: +3 raw_iron, -1 coal]` ([how](docs/tool-results.md)). `bag_changes: false` leaves the line out |
| **Failure log** | On by default. What the bot fails at is counted in a file on your own disk, and `npm run failures` ranks it over all your bots, what ended the most jobs first ([how](docs/failure-log.md)). No model is told of it or asked. `failure_log: false` keeps no count |
| **Run log** | On by default. As a bot plays, its trace gets a sample every ten seconds, what its time went on, and the half minute before each death with what it lost. An alarm in the console and on the page says when it is trapped, keeps dying, can't reach its models or has stopped doing anything, and `npm run scorecard` puts a whole run on one page: how far it got, its deaths and why, its jobs, its cost ([how](docs/run-reports.md)). No model is told of it or asked. `run_log: false` writes none of it |
| **Short tool list** | Off by default. `short_tool_list: true` offers a job some 35 tools and a way to find the rest, which takes more than half off what the tool list costs on every request ([how](docs/short-tool-list.md)) |
| **Companion or helper** | `agent_mode` is `"companion"` by default: a bot with a life and a voice of its own. `"helper"` does what it is asked, in few words, and starts nothing by itself. A profile gives it a personality ([how](docs/companions.md)) |
| **Addressing** | On by default. The bot answers what is said to it, overhears the rest, and with several bots the right one answers ([how](docs/companions.md#whom-it-listens-to)). `addressing: false` takes every line as said to it |
| **People** | On by default for a companion. The bot gets to know who it plays with: gifts, blows, days together, and facts it notes ([how](docs/companions.md#the-people-it-knows)). `people: false` turns it off |
| **Diary** | On by default for a companion. At most one model request for each day of the game writes up what happened; the bot is reminded of it where it happened and with whom ([how](docs/companions.md#its-diary)). `diary: false` turns it off |
| **Wishes** | On by default for a companion in Brain mode. With nothing asked of it, it finds something to do by itself ([how](docs/companions.md#what-it-does-with-free-time)), which costs a model request now and then. `wishes: false` has it wait to be asked |
| **Shared projects** | On by default in Brain mode. Bots in one world split what they are asked into parts on a list they all see, and players can take parts too ([how](docs/shared-projects.md)). A bot on its own notices nothing. `shared_projects: false` turns it off |
| **Quick actions** | On by default in Brain mode. The Brain carries out short orders itself, with one model request ([how](docs/companions.md#short-orders)). `quick_actions: false` leaves everything to the Task |
| **Training traces** | On by default. Every model request and reply, and what happened in the game around them, recorded on your own disk in files a program can read, so a run of the bot can later teach or score a model ([what is written](docs/training-traces.md)). API keys are never written. `training: { capture: false }` turns it off |
| **Corridors** | On by default, with fair play on or off. A walk to somewhere far off is planned twice, as a person crosses country: a rough map of what the bot has seen, walked and tried picks the way, and the bot walks it a short leg at a time, going round what failed. `corridors: false` walks it a stretch at a time toward the goal |
| **Cartography's map** | Off by default, as in Mindcraft-CE (`cartography_enabled`): an optional map service beside the bot, with a terrain block in the prompt and map commands ([settings and routing](docs/cartography.md)). Under fair play it is fed from world memory, what the bot has seen, never the chunks the server sent ([how](docs/world-memory.md#the-map)), and on Bedrock Edition always. With the map on, it also routes every far walk, and corridors walk on where its map ends ([with the map](docs/corridors.md#with-the-map)); with it off, far walks are planned by corridors alone |
| **Exploring** | On by default. `!explore` walks into new ground on a heading it keeps from one call to the next, round water and steep ground and never through them; `!exploreFor` stops as soon as what it looks for is in view. `explore: false` turns it off |
| **Finding players** | On by default. The bot finds a player who is out of view as a person does, by the locator bar and by name tags that show through walls: it is told which way they are, roughly how far, and whether above or below, and it can walk to them, follow them or hand them something ([how](docs/finding-players.md)). `find_players: false` turns it off |
| **Where players look** | On by default. When a player in view speaks to the bot, it is told where they stand, which way they look, and the block, mob or player they look at, so "dig here" and "over there" mean something. A block is named only when the bot has seen it ([how](docs/finding-players.md#where-they-look)). `player_looks: false` turns it off |
| **Hand-overs** | On by default. A bot that another bot brings something stands still for a moment and picks it up, unless it is in danger ([how](docs/shared-projects.md#handing-things-over)). `hand_overs: false` turns it off |
| **Past talk** | On by default. The bot can look up what was said before, in its own saved conversations, after the summary has left it out: what you asked for last week, or what it promised ([how](docs/past-talk.md)). `past_talk: false` turns it off |
| **The page** | Each bot's card on the MindServer page shows its goals, what it does as it happens, what it costs beside the limits, and a map of what it remembers; you can look at each tool call before it is made, try a model before you use it, and change nearly every setting while the bot plays, whole sets of features with one switch ([how](docs/mindserver-page.md)). The same from a terminal: `node main.js status` |
| **Browser view** | Off by default. A page that shows you what the bot sees, live, on Java and Bedrock, in the bot's card on the MindServer page ([how](docs/browser-view.md)). `render_bot_view: true` turns it on |
| **Modules of your own** | Put one in an `extra_modules/` folder and name it in the `extra_modules` setting; it is set up with the built-in ones ([how](docs/framework.md)) |
| **Minecraft** | **Java Edition 26.4**, through libraries pinned to unreleased branches until their releases support it ([list](docs/core-hooks.md#dependencies-pinned-to-a-branch)). 26.3 is played too, when `minecraft_version` names it; 26.4.1 is not yet (it speaks another protocol than 26.4). Older versions may work with `minecraft_version: "auto"`, untested |
| **Bedrock Edition** | **Bedrock Edition 1.26.70**, with `minecraft_edition` set to `"bedrock"`, and 1.26.71 works the same. Experimental: the bot joins, chats, runs the stock skills, and plays fairly with world memory and chest sorting; [what doesn't work yet](docs/bedrock.md#known-gaps). None of the Bedrock code runs for a Java bot |
| **Runs on** | Node 22 |
| **Status** | Experimental. The [changelog](CHANGELOG.md) has the current version and what changed |
| **License** | Inherited code is MIT. What this fork adds is CC0 (public domain). See [ATTRIBUTION.md](ATTRIBUTION.md) |

## Why Fair Play

A Minecraft bot is not a player. The server sends it every block in every loaded chunk, so it knows where
the diamonds are before it has dug anything. It can open a chest through a wall, and it can type commands.
A bot that uses all of that is not playing the same game as the people next to it.

With fair play on, the bot is held to what a survival player in its place could know and do:

- **It knows** what it touches, what a straight line from its eyes reaches, what it remembers seeing, and
  what it hears. Buried ore, a chest in a sealed room and a zombie behind a wall are unknown to it.
- **It finds its way** over ground it has seen. What it has not seen it takes for open ground, and looks
  when it gets there.
- **It does** what a player's hands can: reach is a survival player's reach, and the target has to be in
  view.
- **It never** runs a slash command, turns on cheat mode, or acts while it is an operator or outside
  survival mode.
- **Code the model writes** is handed a stand-in for the bot that follows the same rules.

Every rule has its own switch, so one "cheat" at a time can be turned on to measure what it is worth. The
full guide is [docs/fair-play.md](docs/fair-play.md).

## What This Fork Changes

Compared with Mindcraft-CE's `develop` branch, which it is built on:

| Area | Mindcraft-CE `develop` | This fork |
|---|---|---|
| Finding blocks and mobs | Searches every loaded block, through walls; with its `fair_play` on, off by default, only what the bot sees all around it | Only what the bot touches, sees, remembers seeing, or hears |
| Memory of the world | Named places the model chooses to save; with its `world_memory` on, off by default, the blocks, chests and places the bot saw | World memory: every block the bot has seen, what was in the chests it opened, places it found or was told of (kept apart until it sees them), and a note when a place has changed or something a player would remark on comes into view, per world. The model asks with `!recall` and `!places`. See [docs/world-memory.md](docs/world-memory.md) |
| Travel | Every walk is planned afresh, and digs towards the target when no path is found | A trip to somewhere the bot has been follows the way it walked, in hops that neither dig nor place |
| Route planning | The pathfinder plans over every loaded block, seen or not | It plans over what the bot has seen, takes what it has not seen for open ground, and plans again as the way ahead comes into view. A far trip is first planned on a rough map of the land, and walked a leg at a time along the corridor that picks. See [docs/corridors.md](docs/corridors.md) |
| Chests | Looks in, takes from or puts into the nearest chest | Can be told which chest. Also sorts them: one instruction merges part stacks and puts each kind of item together. The bot keeps whose each chest is, sorts only what was approved, and never mixes two owners' things. Puts its things away where they belong, keeping what it needs, and fetches things from the chests it remembers holding them. See [docs/chest-sorting.md](docs/chest-sorting.md) |
| Smelting | Stands at an open furnace until it is done, with one kind of fuel added to an empty slot, takes whatever is in the output, and digs up the nearest furnace afterwards; with its `smelting` on, off by default, smelts as this fork does | On by default, on Java and Bedrock. Uses only a furnace that isn't in use, plans fuel (coal, then planks, making logs into planks first), shuts the furnace while it works, counts what came out, and picks up only the furnace it placed. Shares a big smelt between the furnaces near each other, and uses blast furnaces and smokers. See [docs/smelting.md](docs/smelting.md) |
| Farming | `tillAndSow` in generated code; `!collectBlocks` breaks any wheat it finds, ripe or not | `!tendField` cuts only crops it sees are ripe, picks melons and pumpkins and leaves their stems, replants and sows, never jumps onto the farmland, and keeps whose each field is. `!sowField` tills and sows wet, free ground, growing a field from its edge. A round takes the harvest to the field's chest, keeping seed and food. Asked, `!compost` and `!boneMealField` make bone meal and use it. See [docs/farming.md](docs/farming.md) |
| Building | One block or one box per command, or model-written code; what was built and what is missing is for the model to remember | `!planBuilding` writes a whole building down and says what it takes; `!buildPlan` places it in an order where every block has something to hold it, and reads what stands there to go on or mend it |
| Reach | The server's distance check | A survival player's reach, and the target must be in view |
| Commands and cheat mode | Available to the model and to players in chat | Cheat mode stays off, slash commands are dropped, and the bot refuses to act as an operator or outside survival |
| Model-written code | Handed the real bot | Handed a stand-in that can only do what a player could |
| Hearing | Not used | Sounds from sources the bot can't see are reported with a direction, never coordinates. A creeper's hiss sets off the creeper reflex at once |
| Creepers | A creeper is one more hostile: nothing knows when it is lit, other actions pause the reflexes that would flee or fight it, and fighting follows it into melee range | A creeper reflex that no action pauses backs off from one about to explode, and finishes one that keeps following, by a hit and a step back or by leaving it behind. Where the bot met illagers, an archer or an explosion, its walks go round for a while. See [docs/threat-reflexes.md](docs/threat-reflexes.md) |
| "Not found" | Means there is none nearby | Means the bot hasn't seen any, and the model is told so |
| Who the bot is | What its profile's prompts say. It answers every line of open chat, or with several bots only whispers | A companion or a helper, with a personality of its own. It tells whom a line is for, knows the people it plays with, keeps a diary and has ideas of its own; short orders take one model request. See [docs/companions.md](docs/companions.md) |
| Several bots on one job | Each works from what it was told, and they talk it over | They share one list, on which each part has one bot or player. Amounts are counted for them, and the part of a bot that dies or leaves goes to another. See [docs/shared-projects.md](docs/shared-projects.md) |
| Tests | About 1,900 offline tests | About 5,500 offline tests, plus live scenarios on a real server that make no model calls |
| Game editions | Java Edition only, its data and packets read where they are needed | One copy of fair play, world memory and chest sorting for Java and Bedrock: what differs by edition is asked of an edition seam. See [Built for Two Editions](#built-for-two-editions) |
| Seeing what the bot sees | A page drawn with the blocks of Java 1.21.4 and before; on a newer version it stays empty | A page that draws the version played, on Java and Bedrock, with what it draws with taken from that version's own client. See [docs/browser-view.md](docs/browser-view.md) |
| Fixes | | Fixes to inherited code, each listed in the [changelog](CHANGELOG.md) |

**Good-neighbor rules:** the bot doesn't break what other players built, whatever skill is digging, doesn't
attack other players or their animals, and on its own idea doesn't take from or fill their chests
([docs/good-neighbor.md](docs/good-neighbor.md)). The guide lists every
[known limit](docs/fair-play.md#known-limits).

## Built for Two Editions

Minecraft's Java and Bedrock editions speak different protocols, and Mindcraft-CE plays Java only. This
fork's features read the game below mineflayer's `bot`: how block states are numbered, what a chunk
section holds, which packets carry a sound, what a chest or a sign keeps in its block entity. Each edition
shapes those its own way.

So instead of a copy of each feature per edition, the features ask an **edition seam**
(`src/agent/edition/`): a short list of questions such as "what does this sign say?" or "where is the
other half of this double chest?", answered once for each edition. Both sets of answers are in the
same code, so the same fair play, world memory and chest sorting run on either edition, and a new feature
needs only the seam's answers for Bedrock to work there too. [docs/edition-seam.md](docs/edition-seam.md) lists every question with each edition's
answer, and says when new code must go through it.

## Quick Start

1. Install [Node.js 22](https://nodejs.org/) (`nvm use` picks the right version) and have
   [Minecraft Java Edition](https://www.minecraft.net/en-us/store/minecraft-java-bedrock-edition-pc)
   26.4.
2. Clone this repository and run `SKIP_BUILD=1 npm install` in it: the variable skips a build that needs
   CMake and that the bot does not need. For Bedrock Edition, set `minecraft_edition` to `"bedrock"` in
   `settings.js`; [docs/bedrock.md](docs/bedrock.md#trying-it) has the rest of the Bedrock setup. The camera
   and the browser view (`allow_vision`, `render_bot_view`) draw with packages that are an optional install:
   `npm install --omit=optional` leaves them out, about 450 MB and two native builds less, and a native build
   that fails no longer stops the install.
3. Copy `keys.example.json` to `keys.json` and fill in what your model provider needs. Choose the model in
   `andy.json` or another profile. The default profile and local providers need no paid key.
4. Start a Minecraft Java server, or open a world to LAN. Set `host`, `port` and `auth` in `settings.js` to
   match it.
5. Run `node main.js`.

Model providers, profiles, online servers, Docker and the rest are covered in Mindcraft-CE's guides, listed in
[docs/README.md](docs/README.md): [getting started](docs/getting-started.md), [models](docs/models.md),
[profiles](docs/profiles.md), [running](docs/running.md) and [configuration](docs/configuration.md).

## Fair-Play Settings

In `settings.js`:

```javascript
"fair_play": "strict",      // "strict" = every rule on, "custom" = strict loosened below, "off" = stock behavior
"fair_play_custom": {
    // "ores_through_walls": true,   // one rule turned off, to measure what x-ray is worth
},
"world_memory": true,       // what the bot has seen, chests, places and the ways it walked; false turns it off
"chest_sorting": true,      // one instruction tidies a player's chests; false leaves the commands out
"smelting": true,           // a free furnace loaded, shut and come back to; false keeps the stock skill
```

For fair play to mean anything the bot must not be a server operator, and under `strict` it stops and says
so if it is made one. A server can add its own protection, such as Paper's anti-xray, but the bot's rules
hold without it. See [Turning It On](docs/fair-play.md#turning-it-on) and
[The Switches](docs/fair-play.md#the-switches).

## Tests

```bash
npm test
```

runs the offline tests. They need no server and no model.

The scripts in `tests/live/` start a throwaway Minecraft server, build each scene from the server console,
and check the bot against it. They make no model calls. They need Java 25 and a Minecraft 26.4 server jar:

```bash
export MC_TEST_JAVA=/path/to/java
export MC_TEST_SERVER_JAR=/path/to/server.jar
node tests/live/fairplay_scenarios.js
```

| Script | What it checks |
|---|---|
| `smoke_scenarios.js` | The layer under the skills, on either edition, first in each suite and done in half a minute: joining through the repo's own start-up, game data, seeing blocks, chat out and back, walking ten blocks, digging by hand, picking up, placing, a block put back where one was dug, a chest, the wait for a chest that can't open called off, crafting twice, a shield put in the off-hand and taken out again, and standing on scaffolding. It stops at the first step that fails |
| `fairplay_perception_smoke.js` | Fair play's sight and hearing on real chunks, packets and sounds, on either edition: an ore inside rock, a chest in a sealed room, a cow in a sealed pen and the dirt under the floor all unknown, a cow behind glass seen, and a door opening, a blast and a cow's cry heard through stone |
| `fairplay_scenarios.js` | Fair play as a whole, as the agent runs it, on either edition: no slash command leaves the client, the wiring check at spawn, buried diamonds left out of what the model reads and never dug for, a chest behind a wall not opened, a block dug just inside a survival player's reach and refused just past it, a zombie fled only once it is seen and never hit through a wall, a pig walked up to before it is hit, model-written code that sees no more than the bot, and no acting as an operator or in creative mode (`--no-world-memory` for the path without memory) |
| `memory_scenarios.js` | World memory as the agent runs it, on either edition: what is in view remembered from real chunk data and what is buried not, a door, a bed, a double chest and a field each remembered as one thing, a sign with what a player wrote on it, a door still known once the bot is walled in, a chest's contents recalled with the way back, the trail, saved places, a place the bot was only told of, a search for sheep answered from memory, and what changed in a minute it could not see, told once (that step waits the minute) |
| `sights_scenarios.js` | What the bot says it came across, read at every few steps: a village walked through, a big cave seen from outside and then gone through, a lava lake walked along and a vein dug along are each told of once, of more kinds than are told at a time the rarest come first, and what `!lookAround` answers is not told again |
| `navigator_scenarios.js` | Travel back along the trail the bot walked |
| `legs_scenarios.js` | Route planning over only what the bot has seen, and the walk itself: jumps, drops, water, ice, loose gravel, getting down off a log left of a felled tree, and a tunnel lit with a torch |
| `pit_scenarios.js` | A bot carried down into a real flooded hollow twenty blocks deep, with nothing in its hands, on a long walk: it climbs out in the time a player would need, and keeps out. Makes its land from the seed, so each scene takes a little longer to start. |
| `ravine_scenarios.js` | A bot at the edge of a real ravine 25 blocks deep, on its way to things on the floor or after a pig on the other side: it may not fall farther than it can live through. Makes its land from the seed, as `pit_scenarios.js` does |
| `hazard_scenarios.js` | Walking past the blocks of the natural world that hurt, slow or trap a player: sweet berry bushes, cactus, magma, a lava pool, lit campfires, cobwebs with and without a way round, soul sand and ice before a pit. Each walk must arrive with no health lost and no fall |
| `lava_scenarios.js` | Digging into lava deep in the rock: a pocket ahead of the tunnel, beside it and over it, for a walk that digs its way and for a tunnel cleared with `!fillBlocks`. In each the hole must be shut with no health lost and no lava let out, and the bot get to the other side |
| `narrow_view_scenarios.js` | A player's field of view (`fov_degrees` 70): what is behind the bot unknown to perception and memory until it turns, turning to dig, open and build against a block behind it, refused behind a wall, a single hit on a pig behind it landed, and not swung where a pig no longer is, and turning round toward an enderman without staring |
| `look_first_scenarios.js` | Skills given a spot by its coordinates look before they decide; `digDown`'s staircase; `goToSurface`; `fillBlocks` under fair play (cheat mode refused, the box filled by hand) |
| `travel_scenarios.js` | Ordinary travel and picking items up, with fair play off; stuck recovery: shut in by stone, and stuck against deep snow; to the Nether and back twice, on the ground each time |
| `explore_scenarios.js` | `!explore` and `!exploreFor`: a heading kept, a wall gone round, a lake not swum into, sand found and remembered, a lake seen earlier turned from before reaching it, a bending tunnel followed |
| `locator_scenarios.js` | Finding a player out of view, with a second player: on the locator bar when far off, off it while they sneak, walked to from 150 blocks away and into a room under the ground, and given up on with the reason when they leave the bar |
| `turning_scenarios.js` | Work that turns a lot, timed at the bot's turning speed: gathering from a tree ahead, one behind and a boulder beside, a bridge one block wide, a ladder up and one down from the floor above, a gap to jump, vines up a tree trunk, a way round a gap walked by a bot too hungry to sprint, and a gap bridged with netherrack; a fall or a stall fails it |
| `edge_scenarios.js` | A bot at an edge stays on its block, on either edition: sneaking against it every way, every key let go at a sprint or on landing on the last bit of a strip, a jump up to the side next, a step down onto a narrow strip at a sprint, lava or a spike under it, a chest clicked and a block built against it there. `--guard=off` takes the bot's own sneak away, to show the slide is real |
| `mining_scenarios.js` | Mining and digging through `collectBlocks`' own skill on a real server, on either edition: a trunk four logs high, a log overhead, iron ore in view and buried in stone, obsidian, a dig stopped part way and asked again, an enchanted pickaxe's speed, sugar cane cut above its bottom block, smelting the iron, and a tunnel dug each way without a step back |
| `night_scenarios.js` | Nights without a bed, on either edition: a bot shut in by its own blocks gets out without breaking someone else's; `!shelter` on flat ground, against a hillside and where the floor is someone's, whole with zombies outside and open again in the morning; by day only from a mob or badly hurt; in again when it looks out in the morning on creepers; shut in by day while no model can decide, until it may come out; nightfall, and a death at night, with nobody to decide |
| `bed_scenarios.js` | Nights in a bed, and deaths, on either edition: which way a bed is set up where there is little room; a carried bed put down, slept in and picked up; the bot's own bed first and taken along, and somebody else's left; a night that isn't skipped since a second player is up; and what the model is told about what a death cost |
| `bedtime_scenarios.js` | To bed by itself as the night falls, on either edition: with a bed in the bag and with its own forty blocks off; not with a zombie close by, nor in the middle of what a player asked for; and with a second player: one who goes to bed late, which it comes out of its shelter for, one who goes first, and one who stays up where one sleeper is enough |
| `villager_scenarios.js` | Villagers, on either edition: a villager's job, level and age, as a real server sends them; `!entities` naming each job, a villager with none, and a child apart; a child not traded with; a cleric's trades shown and one made, the goods counted |
| `skills_scenarios.js` | Mindcraft's stock skills one at a time, on either edition, with fair play off, each in a small scene of its own: `placeBlock` (also over a thin layer of snow, and not over a block of it), `fillBlocks` (by hand, and with cheat mode one `/fill`), `breakBlockAt`, `equip` (a tool, armor), the chest skills, `discard`, `consume`, `attackNearest`, `goToPosition`, `goToNearestBlock`, `goToBed`, `useDoor` (a shut door, and one already open), `digDown` (also straight after a walk), `wait`, `stay`, `moveAway`, `activateNearestBlock`, `goToNearestEntity`, `useToolOn` (shears on a sheep, a bucket on water), `goToSurface`, `defendSelf`, eating when hungry and what `consume` then says, `pickupNearbyItems` and what it reports, and, with a second bot, `goToPlayer`, `giveToPlayer` and `followPlayer` (`--only=useDoor,goToBed` runs the scenes whose names start so) |
| `threat_scenarios.js` | The creeper reflex: a lit fuse read off a real server, how fast it steps away from a creeper seen lit or only heard, how far off it is at the blast, a following creeper finished or left behind, the same by a bot too hungry to sprint, standing orders to fight or flee creepers, a bot cornered by a lit creeper with a shield and without, no false alarms among other mobs or at a lightning strike, and standing up for a player: a mob that goes for a second bot in view taken on, and not one out of sight, one it can't beat, nor one the player provoked (`--runs=` sets the timing runs, 5 by default) |
| `reflex_scenarios.js` | The reflexes on the physics tick, on Java Edition, with nothing told to the bot: a skeleton's arrows stopped by the shield, which comes down once it is gone, a phantom hit until it is dead, a shove at lava held back, the way out of a composter, and a meal that waits for a zombie to be gone |
| `mob_scenarios.js` | The mob reflex, the fight and the enderman gaze guard: what the edition seam reads off a real server (a mob's target and aim, a hit's side), backing away from two zombies, cover from a skeleton, and past a fence post and slabs that are none, an archer behind leaves left alone, a skeleton in a pen with no cover with a shield and without, hits from something unseen, running at low health, a lone zombie fought, one fought with pet wolves standing round it, a ghast's fireballs batted back, standing orders (an armed bot fighting two zombies, backing away from a zombie when told, ignoring or fighting a skeleton when told), an enderman never stared at, how often a night full of mobs interrupts the bot, and how many path searches the reflexes ask for standing by (`--stock` runs the last two with Mindcraft's own reflexes, to compare) |
| `danger_scenarios.js` | Danger zones: a walk across an arena going round where illagers were seen, against the same walk with no zone; a walk out of the middle of a zone; the zones an evoker in view, a skeleton aiming and an explosion heard leave |
| `combat_scenarios.js` | Mindcraft-CE's ranged and pack fighting, under the good-neighbor rules: a skeleton on a ledge shot down with a bow, a blaze shot down, no arrow at an archer behind a wall, none that meets another player in the line of fire (a shot lobbed over their head is let go), none at a named skeleton, a skeleton at the edge of the screen turned to and shot, the sword in hand for phantoms with no bow, a zombie pack beaten on the ground by the fight (with `--stock` and fair play off, built away from), a small slime swiped at. With `--stock`, Mindcraft's own reflexes. The fleet also runs it with fair play off |
| `survival_scenarios.js` | Getting out alive with no orders: out of a lava pool (at its edge, in its middle, two deep), up through the one hole in a stone lid or through ice before the air runs out, up from the bottom of a pond; a bucket filled from a doorway without stepping in the pool; a pickaxe that breaks part way; eating to heal when hurt and not full (Mindcraft-CE's `self_preservation`); one torch set down where the bot stands idle with none near |
| `fight_arena.js` | How well the bot fights, measured rather than checked: rounds of zombies, skeletons and spiders against kits from bare hands to iron and shield, each run several times, recording wins, time, damage, swings, swings per kill and hits the shield stopped (`--runs`, `--only`, `--kit`, `--fair=off`, `--orders=none`, `--shield=between`, `--out`). A yardstick for changes to how the bot fights; `arena_meter.js` holds the measures it shares with its Bedrock twin, `bedrock_fight_arena.js` |
| `routing_head_to_head.js` | Long trips over natural land, measured rather than checked, four ways: fair play off with no map (Mindcraft-CE's own travel on its checkout, this fork's routing on this one), this fork's fair play with world memory, Mindcraft-CE's cartography map with all the bot loaded, and that map fed only what world memory holds (`--contender=stock`, `ours`, `theirs` or `together`, one a run, side by side on their own `--port` and `--map-port`; `--routes`, `--runs`, `--out`; `--night` makes the trips at midnight with monsters about, and records the health they cost; `--no-reflexes` leaves out this fork's threat reflexes, which a trip otherwise has as the bot does). Dry ground, a lake, a wide bay, a mountain unseen and seen first, a second mountain held out (frozen peaks, beyond the kept land), a deep hole, a forest, a taiga, a marsh, a cave system, a climb from a deep cave to the surface, and an ice cave with brittle ice across the way and icicles over it (26.4 on Java): there and back, with time, distance, climb, time in water blocks dug, and the ice that cracked or gave way under the bot. Six more routes are in a second, hillier land, held out too (high ground, a lake, a bay, a mountain, a forest and a canyon): a run plays one land, so they are asked for by name. The two map contenders need a checkout of the map program (`MC_TEST_CARTOGRAPHY`, see `tests/helpers/cartography_service.js`). Each land is made once from its seed and kept (`tests/helpers/seeded_land.js`); `routing_scout.js` finds routes in it, and `cave_scout.js` the ones underground: it saves what a box of either edition's land holds, lists its cave systems, says how alike the two editions' caves are, and finds route ends both have (the editions make a seed's big caves alike, so the cave routes have the same ends on both). `--planner=stretches`, `tiles`, `heights` or `far` picks how this fork's bot makes a long walk, to compare them. `routing_meter.js` holds what it shares with its Bedrock twin, `bedrock_routing_head_to_head.js` |
| `routing_model.js` | The head-to-head's routes with a model at the wheel: a real agent (`main.js`, MindServer and all) is put at a route's start, a player asks it to go to the end in the words Cartography for Mindcraft's results used, and back if it got there. It records each trip as the head-to-head does (arrived within 5 blocks, time, distance, deaths), what the agent said, and the tokens and cost the trip took from the agent's own usage meter. `--contender=stock`, `ours` or `theirs`, `--model=` (**a paid model: ask first**), `--routes`, `--runs`. `fleet.js --driver=model --model=` runs it over the machines, handing each run the model's key in its environment. To measure plain Mindcraft-CE, `fleet.js --code-java=<ref>` runs another Git ref's `src/`, `profiles/`, `main.js` and `settings.js` with this checkout's tests, on the libraries `--libs-java=` names; it works for the head-to-head too |
| `routing_replay.js` | A close-up of one spot on a head-to-head route, on either edition: puts the bot where a trip stalled or fell (`--route`, `--at=x,y,z`, `--back`, `--tour`, `--tp`, `--edition`) and travels on as a trip does, logging each route planned, each one given up and why, each block placed or refused, and where it is each second; `--there-first` makes the trip out first, so the one replayed goes by memory; `--beliefs=` draws what fair legs believe of a box; `--corridor` prints each leg's corridor plan and the tile map round the bot; `--out` saves the trip with its route plans and a track a second apart, `--snapshots` keeps the blocks round the bot wherever it got stuck, drawn in 3D, and `--maps` draws it with `route_map.js` |
| `mob_count_probe.js` | A probe, not a check: how many hostile mobs are about from midnight to mid-morning in a survival world made from a seed, within 48 blocks of a bot at each of four spots, on either edition: all of them, those in the open near its height, and those within 24 blocks (`--seed`, `--spots`, `--until`) |
| `sprint_probe.js` | A probe, not a check: a bot walks a straight line on flat ground, walking only and with sprint held for its first 1, 5 or all 100 ticks, while a second bot watches where the server has it. Prints how far each took it to have gone, the widest gap, and every correction the server sent (`--trace` for each tick; `--speed`, `--sprint`, `--hold` and `--break` try other numbers and key presses in the bot's own physics; `--effect`, `--floor`, `--boots` and `--frozen` put the bot under what changes a player's speed). For telling whether the bot's own movement agrees with the server's, on Bedrock above all, where the server steps the player itself |
| `route_map.js` | Pictures of head-to-head trips over the land they crossed, from any round's file (a fleet round, a head-to-head `--out`, a replay `--out`), old ones too: each route's trips over the shaded land with their stalls, falls and deaths marked, the height along the way, where the time went, the worst moments close up with the route planned there, every trip as a bar over its time, and a page to look round in with a time slider and a 3D view. `--compare=` draws where one round spent more or less time than another. Off unless run, or asked for with `fleet.js --maps` or a replay's `--maps`. The land comes from the kept land, with land made round any route that leaves it. Machines are shown by their number in `fleet.json`, the same in every round, so the pictures can be shared as they are; `--machine-names` shows their names |
| `fleet.js` | Runs the routing head-to-head on several machines at once, Java and Bedrock, and gathers the results into one table: `--jobs=java:lake:6,bedrock:mountain:4` hands each run to the next free slot of a machine that runs that edition (`--routes=java,bedrock` runs every route, two trips of each, as a release does once; `--risky` runs twelve times each the scripts and routes that have hidden a bug that comes and goes, told as so many of 12 and kept apart from the round's own trips), copying this checkout's code over first, and its libraries (installed on each machine the first time a round uses that set; `--libs-java=` and `--libs-bedrock=` take them from another folder or Git ref). Its table gives arrivals and trip times (the middle trip, and the slowest tenth, misses counted at their deadline); Each round's results and every run's log come back here, to `server_data/fleet-rounds/<name>/`, kept 30 days (`--keep` keeps one longer; `--prune` clears old ones, as each round does when it starts), and the machines keep nothing of a run. Before a round of Java trips it checks that the machines hold the same copy of the kept land: a machine with none is given it (a land no machine has yet is made on one and copied to the rest), and over land that differs the round doesn't begin, unless `--copy-land` gives every machine the copy most hold or `--any-land` begins it anyway. `--table=a.json,b.json` reprints rounds already run, and `--maps` draws a round's pictures with `route_map.js` when it ends. `--suite=java,bedrock` runs whole live suites the same way, every script in each view a job of its own, the longest first; a machine's `maxRuns` caps its runs at once over both editions, and `--scene-cap=` its scenes. `--unit` runs the unit tests of the checkout as it is on the machine with the most room for them (`--unit=each` on every one, `--unit-files=` only some) and exits with their code. The machines are listed in a `fleet.json` kept out of the repository (`fleet.example.json` shows its shape); without one, it runs on the machine it is started on. A machine that doesn't answer is left out, asked again every two minutes (`--look-again=`), and taken on once it is back |
| `wiring_trace.js` | What is attached to a running agent, measured rather than checked: it starts the whole agent with every module on and lists every method of the bot, the agent, the action runner and the mode controller that something replaced, in order, with the file that did it and the moment of the start it came after; the handles modules leave on them; and which files listen to which of the bot's events. For reading when changing how modules attach |
| `neighbor_scenarios.js` | Good-neighbor rules: a plank wall and a dirt wall the bot saw go up are never dug through, a plank it is told to break is refused with the reason and broken once when a player allows it, collecting logs fells a tree and leaves a log cabin standing, and a corridor it walked that someone walls up with planks as it watches is neither dug through nor round. Mobs that are someone's (named, young, tamed, on a lead, fenced in) are left alone beside a wild one that is taken, a pen is hunted in once a player allows it, fire, lava and TNT are refused beside a build, a second player is never attacked, and a garden a player marks in chat is neither dug nor walked through |
| `storage_scenarios.js` | Chest sorting, and whose chests may be sorted: a chest of part stacks, a full chest, and a chest, a double chest, a barrel and a trapped chest sorted together; a chest sealed in stone never found; a room several players share, where a sort touches only the chests it was approved for; a chest the bot places or digs up; and a chest and a barrel named by where they are, looked into, taken from and put into |
| `stow_scenarios.js` | Putting away and fetching in a storage room people share: where things go, what the bot keeps, and the chests it may not use left as they were; a sign and a player's word for what a chest is for, an inbox filed, iron brought to a player, a full bag emptied while gathering, a tool fetched or made, a barrel and a shelf used as chests. A chest nobody has spoken for and a player's chest stay shut on the bot's own idea by every way in; a player says one is loot, or that every chest far off is, and the bot takes from it and never fills it |
| `stash_scenarios.js` | Valuables put away by the bot itself, on either edition, with a home and a tunnel 160 blocks off: diamonds into one camp chest and later brought home, iron from six on and not what the job needs, the bag emptied before a trip, a player asked first, and a first chest made of three logs |
| `farming_scenarios.js` | Tending a field: only ripe crops cut, every cell replanted, nothing trampled, a field behind the bot found by looking, a stranger's field left alone; making a field by water, growing one from its edge, keeping clear of a stranger's; the harvest taken to the chests by the field that are for it; melons and pumpkins picked and their stems left; bone meal made at a composter and young wheat ripened with it; its own field tended on its own idea; a ripe crop whose dig fails cut on a later pass; sugar cane cut above its bottom block |
| `building_scenarios.js` | Building from a plan: a hut from floor to roof with its door, a wall that runs out of planks and is finished with more, a hole mended, a room cut into a bank, a floor changed for another under a torch and a chest, a hut across a slope, a tower higher than the bot reaches, a house from a schematic turned to where its door was asked for, a house looked over, saved and mended, and the same blocks set in cheat mode |
| `storage_agent_scenarios.js` | The whole agent, told about chests in plain words, on either edition: "that chest is mine", "sort my chests", "keep them tidy", with the chests read back by a second player of the script's own. On recorded replies by default; `--live-model` asks a real model (`--model=`, **paid: ask first**) and reports how often each step came out right over `--runs=` conversations |
| `smelting_scenarios.js` | Smelting: the glass test, with the furnace found again while it burns, fuel from logs made into planks, a furnace placed and picked up, a furnace in use left alone, one behind a wall not used, a remembered furnace cleared, a smelt stopped half way and gone on with, a furnace loaded and left and collected, and lava from a lava cauldron, with the empty bucket for it in the bag, in the bot's own chest, or on its shelf, fuel that is only in the furnace, a bag too full for what is done, a stop just as the furnace opens, iron swords melted down, sand shared between a row of three furnaces, and raw iron put in a blast furnace and raw beef in a smoker |
| `browser_view_scenarios.js` | The browser view (`render_bot_view`), on either edition, with a stand-in for the page that runs its own meshing worker, so no browser is needed: each block of a scene known to the page and drawn, a turn of the head, a block broken and placed, a mob that comes and goes, land left behind, and the Nether and back. `--hold` leaves the scene open to look at in a browser |
| `crafting_scenarios.js` | Crafting through `craftRecipe` on a real server, on either edition, several rounds of each: planks from four logs, sticks straight after, sixteen sticks in a row, the planks' recipe chosen over bamboo when sticks are asked for twice over, three pickaxes at a table the bot puts down, a stone pickaxe and a furnace from two of the stones their recipes take, a stew from two kinds of mushroom, a cake that gives its buckets back, a craft with a full bag, one stopped partway, and one cut short by a death |
| `agent_scenarios.js` | The whole agent (the MindServer, an agent's own process, a real server) on recorded replies, on either edition: a crafting goal through the Brain, Task and RP roles, its logs taken from a tree the bot has to look round for; a minute idle with no model asked; a dig cancelled part way by "stop"; the route of a walk told to the MindServer page as it is walked, and its map; and the agent out of the world at once when it is stopped. `--live-model` runs the crafting goal with a real model (`--model=`, **paid: ask first**) |
| `gym.js` | Not a test of the code but a measure of a model: it plays small scenarios as the whole agent (collect logs, craft a pickaxe, say what it holds), a program checks each one, and the round is a table of how many passed and what they cost. Every run is recorded as a training trace with its verdict. Without a profile it plays recorded replies, which is free and checks the gym itself; with one it asks that profile's models, which a hosted provider charges for. See [docs/gym.md](docs/gym.md) |
| `long_play.js` | Not a test either: it leaves one bot, or several together, alone in a survival world for hours, up to a sum of money, saves the world every half hour so that any of them can be played on from, and ends with a scorecard ([how](docs/run-reports.md#a-long-play)). A hosted model is paid for |
| `companion_scenarios.js` | A companion and a second client playing a person, on either edition: a thing tossed to the bot is a gift and a block's drop is not, a blow is down to whoever swung, being killed by someone is remembered of them, open chat reaches the bot, and the next dawn has the day written up once (on a recorded answer) |
| `run_log_scenarios.js` | A whole agent on recorded replies, on either edition: what a job's time went on, the black box of a death, the alarm at the third in a row, and the scorecard, all read back from the trace it wrote |
| `server_away_scenarios.js` | The whole agent when its server goes away, with no model, on either edition: away for over a minute the bot waits, says so once and is back in the game with the server; stopped as it waits, it stays out until it is started; and on Java a bot that is banned is given up on |
| `play_world_scenarios.js` | A survival world, on either edition, is saved while a bot plays in it and started again from that save: the land, the bag and the bot's place are as they were |
| `order_scenarios.js` | A helper and a companion side by side, each a whole agent, on recorded replies, on either edition: a line that names nobody is answered by one of them, and of the two the one called by name in open chat comes, with one request; at work the helper halts as it hears an order, seconds before its Brain has answered, and turns round for the person behind it; a reflex its model switches off for a job is on again after it; left alone the companion has a wish and the helper none |
| `project_scenarios.js` | Three bots and a second client playing a person, on recorded replies, on either edition: one request to two bots is one project, each bot gets a part of its own, logs are counted over bags and a chest, one made into planks included, a part the person takes is left alone, and a third bot takes over from one that died and one that left. Then the person is told once that all is done |
| `crew_scenarios.js` | Two bots that play together, each a whole agent, with no model, on either edition: both with a bed are in it as the night falls, and the night is over; with one bed between them the one that has it finds out that it lay there for nothing, and both are shut in until the morning; and the next evening it waits for the other to go first. Then one brings the other bread, as it walks off, as it digs, and where it has to step up to it |
| `team_scenarios.js` | A helper and the bot it helps, each a whole agent, on recorded replies, on either edition: told to follow, the helper does, with one request, and its lead reads so; it leaves the follow for its bed once its lead lies down, or digs itself in when it has none, and follows on in the morning; a lead it lost sight of is waited for and followed again; and an order that is carried out is told to the lead as done |
| `shared_chests_scenarios.js` | Two bots and a second client playing a person, with no model, on either edition: what one bot puts in a chest of its own the other takes from it and adds to, and reads whose it is; a chest put down for the person, or one they say is theirs, stays shut to it; and what a bot shared can still be used once that bot has left |
| `live_settings_scenarios.js` | Settings changed while the bot plays, as the MindServer's page changes them, on either edition: a prompt, a model and limits taken up without leaving the world, a feature switched off only once the dig under way is done, fair play off and on with a sealed block known and unknown by it, every feature off and on with a walk each way, the page of what the bot sees up and down, a mistake turned down whole, an endless follow that goes on, and a restart put off. No model is asked |
| `narration_scenarios.js` | The whole agent's automatic behaviours beside the model's own work, on recorded replies, on either edition: three torches placed by the model's calls while automatic torch placing keeps out of the way, what of it reaches chat, and the automatic placing back once the agent is idle |
| `conversation_scenarios.js` | Bots that talk to each other, on recorded replies, on either edition: two pairs of whole agents at once (native tools with native tools, text commands with a Brain), one of each asking the other something and ending the conversation. Both know it is over and no model is asked in the 45 seconds after. A bot that mines stone hears a person after the block under way and does what is asked now, and mines on to the end when another bot speaks. Then a partner that leaves the game in the middle, which the other is told once |
| `page_scenarios.js` | What the MindServer page does with a bot, on recorded replies, on either edition: its tool calls held, run, changed and skipped from the page while a zombie comes, then the live log, the map from its memory, a mark on a call, a changed limit, a model tried, and the same from a terminal |

The scripts that run fair play use strict's view, a player's screen. `MC_TEST_VIEW=all` (or `--view=all`) runs them
seeing all around instead, which tells a failure that comes from the view apart from one in what the scene is
about; a release runs them both ways. `narrow_view_scenarios.js` is about the view itself and always uses the
screen. `fleet.js --suite=java` runs every script here both ways, each in the next free slot, with a line for each
and its whole log kept (`--views=narrow` or `--views=all` for one way). It spreads them over the machines in
`fleet.json`, or, without one, side by side on the machine it is started on, so the suite takes about as long as
its longest script. `MC_TEST_TURN=instant` (or `--turn=instant`) has the bot turn its head at once, as mineflayer
does, instead of at strict's speed, to measure what a player's turning costs a scene; the fight arena takes both
switches too. `MC_TEST_FAIR=off` (or `--fair=off`) runs a scene with fair play off, for what works without it: the
world memory script (`memory_scenarios.js`) then checks that memory still records only what was in view. The suite
runs the fighting and staying-alive scripts (`combat_scenarios.js`, `mob_scenarios.js`, `survival_scenarios.js`)
once more with fair play off, as a server with it off plays them; a scene that needs fair play, such as a hit from
something unseen, is skipped there and says why. `MC_TEST_VERSION=26.3` plays a script, or a fleet round's Java
runs, on Java 26.3, with that version's server jar beside the other. The Java suite plays five of its scripts on
26.3 as well, about six minutes for one machine. `--repeat=10` with `--only=` makes one step of a script ten times
on its one server, for a failure that comes and goes (`legs_scenarios.js`, `neighbor_scenarios.js`,
`turning_scenarios.js`, `farming_scenarios.js`, `building_scenarios.js`, `combat_scenarios.js`, `look_first_scenarios.js`,
`travel_scenarios.js`, `threat_scenarios.js`, `mob_scenarios.js`, `explore_scenarios.js`, `locator_scenarios.js`, `night_scenarios.js`,
`bed_scenarios.js`, `bedtime_scenarios.js` and `fairplay_scenarios.js` take it). `fleet.js --slow` is for a failure that shows only on a busy computer: each run,
bot and server, is held to one core with two busy programs beside it (`--slow=4` for four), while the rest of the
machine stays free. It finds bugs and is no part of a release, since everything in it takes longer. It needs Linux
or WSL; other machines sit the round out.

Every script in the suite is one set of scenes for both editions. `--edition=bedrock` (or
`MC_TEST_EDITION=bedrock`) runs one on a throwaway Bedrock server instead (see
[docs/bedrock.md](docs/bedrock.md)), and `fleet.js --suite=java,bedrock` runs them all on both.
`tests/live/stage.js` holds what differs between the two consoles, so a scene is written once.

The scripts that run the whole agent replay recorded model replies, so they cost nothing. `--live-model` has
`agent_scenarios.js` and `storage_agent_scenarios.js` call a real model instead. Each run leaves its server's
folder under `server_data/`, which can be deleted.

`prompt_cache_check.js` is only for a paid model, and needs no server: with `--paid` it plays a short task on
Claude and checks that the requests are read from Claude's prompt cache (see
[docs/prompt-caching.md](docs/prompt-caching.md)). The suite leaves it out.

`fairplay_perception_bench.js` times fair play's perception rather than checking it, once per release. It
makes a world of normal terrain from a fixed seed, takes each timing five times, and compares the middle
values with the last release's, kept in `tests/live/perception_bench_results/` (a file for each release) under the seed and game
version they were measured on (one seed makes different land in different game versions). It fails if a fair
timing is more than 1.5 times its last value plus 3 ms; `--record` saves the result for the version in
`package.json`. Its plain timings are taken seeing all around, as releases before the narrow view were; those
named `narrow_` use strict's own view, and `narrow_turning_logs64_8turns` times a search after each of eight
turns round the circle. Timings depend on the computer, so compare releases measured on the same one:
mineflayer's own searches are timed alongside as a yardstick.

What the server jar unpacks on its first start (and for Paper, downloads and patches) is kept in
`server_data/jar-cache` and shared by every run after. `MC_TEST_JAR_CACHE` picks another folder; `off` gives
each server its own copy again. Run the live scripts one at a time: they share a port and that folder.

Each run's world goes in a new folder under `server_data`, and the next run clears away those over an hour old
(`tests/helpers/test_worlds.js`): what the server made goes, and the results a script wrote there (a model run's
results, replies and log) stay. `MC_TEST_KEEP_WORLDS=1` keeps them all whole, to look into a world after a run. A
server that doesn't start is stopped at once and its folder removed, and the error shows the end of its log.

## Documentation

| Page | What it covers |
|---|---|
| [docs/fair-play.md](docs/fair-play.md) | What fair play does, every switch, known limits, and the code layout |
| [docs/perception.md](docs/perception.md) | What the bot has seen and heard: the rules of sight, what perception answers, and the modules that build on it |
| [docs/route-planning.md](docs/route-planning.md) | How a route is planned over what the bot has seen: what unseen ground counts as, what a walk looks at as it goes, and what each kind of step costs |
| [docs/world-memory.md](docs/world-memory.md) | What the bot remembers with world memory on, what the model can ask, and how changes are noticed |
| [docs/chest-sorting.md](docs/chest-sorting.md) | Whose chests the bot sorts, what a sort does, putting away and fetching, what the model can ask, and what happens when things go wrong |
| [docs/smelting.md](docs/smelting.md) | How the bot smelts: which furnace, which fuel, the wait with the furnace shut, when it stops, and loading a furnace and coming back |
| [docs/farming.md](docs/farming.md) | What a round of tending a field does, whose fields the bot tends, and what the model can ask |
| [docs/building-plans.md](docs/building-plans.md) | Building from a plan: how a plan is written, the order it is built in, and what the model can ask |
| [docs/past-talk.md](docs/past-talk.md) | Looking up what was said before: what the bot finds, and how it searches |
| [docs/threat-reflexes.md](docs/threat-reflexes.md) | The threat reflexes: when the bot backs off from a creeper or other mobs, when it fights, what it knows, how it holds other work, and the danger zones its walks go round |
| [docs/nights-and-deaths.md](docs/nights-and-deaths.md) | What helps the bot through a night and past a death with nobody watching: a shelter, a bed, what was lost and what fetching it takes |
| [docs/companions.md](docs/companions.md) | Companions and helpers: who the bot is and how it talks, whom it listens to, the people it knows, its diary, and its own ideas |
| [docs/shared-projects.md](docs/shared-projects.md) | Shared projects: how several bots and players split a job, what is counted, and when a part goes to another |
| [docs/stuck-recovery.md](docs/stuck-recovery.md) | Stuck recovery: what a walk tries when it is stuck or shut in, digging rock by hand, and what the model is told |
| [docs/good-neighbor.md](docs/good-neighbor.md) | Good-neighbor rules: what the bot leaves alone, how a player allows it, and places where it breaks nothing |
| [docs/tool-care.md](docs/tool-care.md) | Which tool a walk digs with, and when it spares one |
| [docs/trips.md](docs/trips.md) | Going to a place by its coordinates, and saying how the trip may get there |
| [docs/corridors.md](docs/corridors.md) | Corridors: the map a long walk is planned on, what a crossing costs, how a leg is walked and what a failed one marks, the far view, and why it is fair |
| [docs/explore.md](docs/explore.md) | Exploring: the two commands, how the bot keeps its heading and gets round what is in the way, and why it is fair |
| [docs/finding-players.md](docs/finding-players.md) | Finding players who are out of view: what the bot is told, how it goes to them, and why it is fair. And where a player who speaks looks |
| [docs/storing-valuables.md](docs/storing-valuables.md) | Storing valuables: what the bot puts away by itself, when, where, and what it asks a player |
| [docs/brain.md](docs/brain.md) | The owner's notes, goals with steps, what the Brain can look up, and what a model is told is worth acting on |
| [docs/tool-results.md](docs/tool-results.md) | What the model is told after each action, and what it can look up |
| [docs/failure-log.md](docs/failure-log.md) | What your bots fail at most, counted on your own disk |
| [docs/short-tool-list.md](docs/short-tool-list.md) | A shorter tool list on each request, with a way to the other tools |
| [docs/browser-view.md](docs/browser-view.md) | The page that shows what the bot sees: turning it on, what the first time on a game version fetches, and what it doesn't show |
| [docs/framework.md](docs/framework.md) | How a feature attaches to an agent: modules and their manifests, the kernel, lifetimes, the order everything runs in, and modules of your own |
| [docs/prompt-caching.md](docs/prompt-caching.md) | How a model request is laid out so its start repeats, and the cache markers Claude gets |
| [docs/edition-seam.md](docs/edition-seam.md) | What differs between Java and Bedrock below mineflayer, the one place this fork asks about it, and how to add a question |
| [docs/mindserver-page.md](docs/mindserver-page.md) | What the MindServer page shows of a bot, how its settings are laid out, what can be done from it, and the commands for a terminal |
| [docs/run-reports.md](docs/run-reports.md) | How a run went: where the time went, each death second by second, the alarms, the one-page scorecard, and leaving a bot alone for hours |
| [docs/training-traces.md](docs/training-traces.md) | What a run of the bot records for training: every model request and reply, what happened around them, where the files go and how to turn it off |
| [docs/gym.md](docs/gym.md) | Measuring a model as the whole agent: small scenarios a program checks, the table a round gives, and its recorded examples |
| [docs/model-notes.md](docs/model-notes.md) | How models have played in the gym |
| [docs/README.md](docs/README.md) | Mindcraft-CE's guides: getting started, models and providers, profiles, running on servers and in Docker, configuration (inherited) |
| [docs/agent-system.md](docs/agent-system.md) | Native tools and the Brain, Task and RP agents (inherited) |
| [docs/bedrock.md](docs/bedrock.md) | Bedrock Edition: what works, what doesn't, how to try it and how to test it |
| [docs/core-hooks.md](docs/core-hooks.md) | Every edit this fork makes to an inherited file, and why |
| [docs/library-forks.md](docs/library-forks.md) | The forks of the Minecraft libraries this fork runs on, and how they are kept |
| [docs/upstream.md](docs/upstream.md) | The fixes offered back to Mindcraft-CE and the libraries |
| [docs/FAQ.md](docs/FAQ.md) | Common problems (inherited) |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version, for both editions |
| [CHANGELOG-bedrock.md](CHANGELOG-bedrock.md) | A closed record from before 2.0.0, when a `bedrock` branch pinned Bedrock Edition's libraries apart from `main`: what changed in those pins |
| [CHANGELOG-framework.md](CHANGELOG-framework.md) | A closed record from before 3.0.0, when a `framework` branch had this fork on its modules, with releases of its own: what changed in those |
| [ATTRIBUTION.md](ATTRIBUTION.md) | Credits, and which license covers which files |

## Where It Came From

This fork stands on other people's work, and most of the code here is theirs.

- **[Mindcraft](https://github.com/mindcraft-bots/mindcraft)** is the original project: an LLM agent that
  plays Minecraft through [Mineflayer](https://github.com/PrismarineJS/mineflayer), by
  [@kolbytn](https://github.com/kolbytn), [@MaxRobinsonTheGreat](https://github.com/MaxRobinsonTheGreat),
  [@icwhite](https://github.com/icwhite), [@Ninot1Quyi](https://github.com/Ninot1Quyi) and its
  contributors. It is described in the paper
  [Collaborating Action by Action: A Multi-agent LLM Framework for Embodied Reasoning](https://arxiv.org/abs/2504.17950).
- **[Mindcraft-CE](https://github.com/mindcraft-ce/mindcraft-ce)** is the community edition, by
  [@Sweaterdog](https://github.com/Sweaterdog), [@riqvip](https://github.com/riqvip),
  [@uukelele](https://github.com/uukelele), [@mrelmida](https://github.com/mrelmida) and its contributors.
  Its **`develop`** branch, the base of this fork, includes its agent system: native tool calling, the
  Brain, Task and RP agents, tool narration and model routing.
- **[Mineflayer](https://github.com/PrismarineJS/mineflayer)** and the PrismarineJS libraries speak the
  Minecraft protocol. This fork runs on forks of them that carry game versions and fixes not released yet
  ([docs/library-forks.md](docs/library-forks.md)).

What this fork adds on top is fair play (`src/agent/fairplay/`), perception (`src/agent/perception/`), world memory
(`src/agent/memory/`), most of the other modules listed in `src/agent/modules.js`, Bedrock Edition (`src/agent/bedrock/`),
their tests, and the fixes in the changelog.

If you use Mindcraft in research, please cite the original paper:

```
@article{mindcraft2025,
  title = {Collaborating Action by Action: A Multi-agent LLM Framework for Embodied Reasoning},
  author = {White*, Isadora and Nottingham*, Kolby and Maniar, Ayush and Robinson, Max and Lillemark, Hansen and Maheshwari, Mehul and Qin, Lianhui and Ammanabrolu, Prithviraj},
  journal = {arXiv preprint arXiv:2504.17950},
  year = {2025},
  url = {https://arxiv.org/abs/2504.17950},
}
```

## Staying in Step With Upstream

`main` is Mindcraft-CE's `develop` branch plus this fork's work, so an upstream update comes in by
merge:

```bash
git fetch upstream
git merge upstream/develop
npm install && npm test
```

The merge is the easy part. What to expect, and what to do after it:

| What upstream changed | What happens | What to do |
|---|---|---|
| `README.md` | A conflict every time, because this fork's is rewritten | Keep this one. Setup and configuration live in Mindcraft-CE's guides under `docs/` ([docs/README.md](docs/README.md)), which merge as they are |
| A file this fork hooks | Usually merges by itself. Now and then, a conflict at the hook | Fix it by hand. [docs/core-hooks.md](docs/core-hooks.md) lists every hook and why it is there |
| New code that searches the bot directly | Merges cleanly | A lint test fails and names the line. Send the search through `world.js` |
| A new setting | Merges cleanly | Tests name it: say when a change of it is taken up (`applies` in `settings_spec.json`), and give it a section in `src/mindcraft/public/settings_sections.js`. Until then a change of it restarts the bot, and it stands under Other |
| A change next to one of this fork's own edits | Merges cleanly but can come out wrong: a function both sides added, now there twice, or this fork's condition left in front of their new branch so it never runs | Read `git diff HEAD` of every inherited file that merged by itself |
| Code this fork has replaced | Merges cleanly, the tests pass, and **their change does nothing here** | Read their change and carry it over by hand. The same page lists the replaced pieces |

Where both sides changed the same thing, take theirs when it does about what this fork's did, or better.
Where this fork's was better, take theirs in the merge and put this fork's behavior back in a commit of its
own afterwards, with a test. Keep this fork's side in the merge itself only where it already holds their
change and differs just by asking the edition seam or fair play's world queries.

The first four rows announce themselves. The last two are silent, so the list of replaced pieces is worth
reading against upstream's changes after every merge. This fork keeps that list short by putting its own
version of something in its own module and leaving a small hook in the inherited file.

Code from other forks can't come in by merge, because their history doesn't line up with this one. It is
ported by hand, after checking its license, and credited in [ATTRIBUTION.md](ATTRIBUTION.md).

## Contributing

This is a personal project, and it isn't set up to take contributions. There are two better homes for
your work:

- **Fork it.** Everything this fork adds is in the public domain, so take it and make it yours.
- **Contribute to [Mindcraft-CE](https://github.com/mindcraft-ce/mindcraft-ce)**, the community edition
  this is built on. A fix or a feature there reaches everyone, this fork included.

Fixes this fork makes to inherited code are kept in their own commits, so they can be offered to
Mindcraft-CE one at a time. [docs/upstream.md](docs/upstream.md) lists those offered so far, to Mindcraft-CE and to
the libraries. [AGENTS.md](AGENTS.md) holds the working rules used here, if you want the same
approach in your fork.

## License

Two licenses apply, to different parts:

- **Code inherited from Mindcraft and Mindcraft-CE** is under the [MIT License](LICENSE).
- **What this fork adds** is dedicated to the public domain under [CC0 1.0](LICENSE-CC0). Take it, change
  it, ship it, with no conditions.

[ATTRIBUTION.md](ATTRIBUTION.md) says which files are which, and credits the projects and ideas this fork
builds on.
