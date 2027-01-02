# Bedrock Edition

This bot plays Minecraft Bedrock Edition too, the edition on consoles, phones and Windows. Bedrock support
is **experimental**: it works, with the gaps this page lists. This page says what works, what doesn't, how
to try it, and how to test it.

The code for Bedrock is beside Java's, behind the `minecraft_edition` setting, and none of it
runs for a Java bot. The rest of what Bedrock needs is in the libraries under the bot, whose Bedrock work
isn't released yet: the bot installs this fork's own forks of them ([library-forks.md](library-forks.md)), the
same ones for both editions. `minecraft_edition` picks the edition: a bot set to `"java"`, the default, plays
Java Edition, and one set to `"bedrock"` plays Bedrock.

## Status

Checked against a Bedrock Dedicated Server, version 1.26.71, in survival and offline mode.

| | |
|---|---|
| **Works** | Joining and spawning. Reading the blocks around the bot, and the biome it is in. Chat, both ways. Walking with the pathfinder, at a speed the server accepts. Digging, picking up drops, placing blocks. Chests, crafting, smelting, farming, fighting, sleeping and the rest of Mindcraft's stock skills, listed under [Skills](#skills). Eating by itself when hungry. Fair play, world memory and chest sorting. The whole agent starts, hears a player and answers through a model |
| **Does not work yet** | See [Known Gaps](#known-gaps). In short: fair play hears less than on Java, and cheat mode writes a block that faces a way in Java's terms |
| **Not tried** | Signing in to a server in online mode. Realms. Other server software. The End, and life in the Nether beyond going there, walking and coming back. Screenshots |

Treat a Bedrock bot as something to experiment with on a world you can afford to lose.

## Skills

The skills are Mindcraft's own. They were written for Java Edition, and there is one copy of them for both
editions. Each one below is run on a Bedrock server, in a small scene of its own, and the world is checked
afterwards:

| | |
|---|---|
| **Gathering and building** | `collectBlock` (logs by hand and overhead, ore in view and buried in stone, obsidian, stopped partway and asked again, with an enchanted pickaxe), `breakBlockAt`, `placeBlock` (over a thin layer of snow, and not over a block of it), `fillBlocks` (by hand, and with cheat mode one `/fill`), `digDown` (also straight after a walk), `pickupNearbyItems`, `tillAndSow` |
| **Making things** | `craftRecipe` (in the bot's own grid, and at a crafting table), `smeltItem`, `clearNearestFurnace` |
| **Items** | `equip` (a tool, armor), `discard`, `consume`, `putInChest`, `takeFromChest`, `viewChest`, `useToolOn` (shears on a sheep, a bucket on water) |
| **Getting around** | `goToPosition`, `goToNearestBlock`, `goToNearestEntity`, `goToSurface`, `moveAway`, `stay`, `wait`, `useDoor`, `activateNearestBlock`, `goToBed` |
| **Other players** | `goToPlayer`, `followPlayer`, `giveToPlayer` |
| **Villagers** | `showVillagerTrades`, `tradeWithVillager`, and `!entities` naming each villager's job and level and listing children apart |
| **Fighting** | `attackNearest`, `defendSelf` |

`avoidEnemies` runs in `fairplay_scenarios.js` instead, with fair play on: the reflex that flees a monster
in view calls it.

One scene on flat ground shows that a skill works, not that it works everywhere. Most of the scenes are in
`tests/live/skills_scenarios.js`, with fair play off; crafting, mining, smelting, tilling, picking items up
and trading have scripts of their own (`crafting_scenarios.js`, `mining_scenarios.js`,
`smelting_scenarios.js`, `look_first_scenarios.js`, `travel_scenarios.js`, `villager_scenarios.js`).
`skills_scenarios.js` runs the same scenes on a Java server ([Testing](#testing)).

## Trying It

1. Install as the [README](../README.md#quick-start) says.
2. In `settings.js`, set `"minecraft_edition": "bedrock"`. That one setting switches editions: the version
   and the port follow it while they are `null`, which is how they come, and are then the server's own
   version and port 19132. Set the server's address, and the version or port if yours differ:

   ```js
   "minecraft_edition": "bedrock",
   "minecraft_version": null,     // the server's own; or name it, such as "1.26.70"
   "host": "the server's address",
   "port": null,                  // 19132; or the Bedrock server's game port if it was changed
   "auth": "offline",
   ```

3. Run `node main.js`.

| Setting | On Bedrock |
|---|---|
| `minecraft_edition` | `"bedrock"`. `"java"`, the default, plays Java Edition |
| `minecraft_version` | `null` or `"auto"` to take the server's, or a Bedrock version. A Java version left here is refused when the bot starts, with a message that says what to set |
| `port` | `null` for 19132, Bedrock's usual port, or the Bedrock server's game port. `-1` means 19132 too. Nothing is scanned for |
| `auth` | `"offline"` for a server in offline mode. `"microsoft"` signs in with an Xbox account; this has not been tried |

## Versions

A Bedrock server refuses a client that speaks another protocol version, and the libraries learn a new
version some days after it is released. What that means in practice:

- **The bot speaks 1.26.70.** Release 1.26.71 uses the same protocol, and the bot joins it as it joins
  1.26.70: every step of the smoke test below passes on 1.26.71. With `minecraft_version` on `"auto"`
  nothing needs setting for it.
- **A release that changes the protocol locks the bot out** until the libraries have it. Small releases
  usually don't change it; a new second or third number (1.26.80, 1.27) usually does.
- **Consoles can't be held back.** They update themselves, and they join only a server whose version
  matches theirs. A server that consoles play on therefore has to be kept current, and on such a server
  the bot will be shut out for a while after an update that changes the protocol. Holding the server back
  keeps the bot in and the consoles out. No setting fixes this; it is worth knowing before relying on the
  bot.

## How the Connection Works

A Bedrock bot is started by its own module, `src/agent/bedrock/connect.js`. Inherited start-up code hands over to
it in three small places, and four more hooks have the skills know Bedrock's bed, door and zombified piglin, and
its item numbers below 0 ([Hooks for Bedrock Edition](core-hooks.md#hooks-for-bedrock-edition)). Under it,
mineflayer's Bedrock edition adapter turns Bedrock's packets into the same `bot` the Java code uses. None of those
libraries are released with Bedrock support yet; `package.json` pins this fork's own forks of them, and
[core-hooks.md](core-hooks.md#dependencies-pinned-to-a-branch) lists where each comes from.

- **Finding the server.** The bot asks the address in three ways: the older transport, the newer one as
  it is announced on a local network, and the newer one over HTTP on the game port. A current dedicated
  server answers only the last. So the game port must be reachable over TCP, and the server's UDP port
  range (`server-udp-ports` in its `server.properties`) over UDP.
- **The server's key.** In the HTTP exchange the server shows a key. A stock server makes a new one every
  time it starts, in online mode and offline mode alike, so there is nothing to compare it with. The bot
  accepts it and prints it. It trusts whoever answers at the address in its settings, as a Java bot does
  on an offline-mode server.
- **One copy of the skills.** The skills and this fork's modules are written against the `bot` mineflayer
  gives on Java, and are not copied for Bedrock. Where the adapter's `bot` differs in shape, the Bedrock
  module puts the Java shape back on the bot (`java_shapes.js`); where the adapter is simply wrong, it is
  fixed in the adapter; what Bedrock can't do is listed under Known Gaps.
- **One copy of fair play, world memory and chest sorting.** What those read below the `bot` (how block
  states are numbered, what a chunk section holds, the sound packets, what a block entity keeps) they ask
  of the [edition seam](edition-seam.md), and the Bedrock module answers its questions for Bedrock
  (`src/agent/bedrock/edition.js`). A question the Bedrock module leaves unanswered fails a unit test.
- **The same player each time.** A server in offline mode knows a player by an ID the client makes up. The bot makes
  its own from its name, so when it joins again it has its bag, its place and its bed, as on Java. A bot renamed is
  a new player.
- **Coming back after a crash.** A bot that is killed instead of leaving stays on the server's player list
  for some seconds. A bot of the same name that joins in that time is turned away. Wait half a minute.

## Known Gaps

Things that don't carry over from Java, or don't yet. Some will close as the libraries grow; some may
stay.

| Gap | What happens today |
|---|---|
| **Fair play** | Works, with the two limits in the next rows. Checked on a server by `fairplay_perception_smoke.js`: sight (the bot knows the blocks and mobs in view, and not ore inside rock, a chest in a sealed room, a mob behind a wall or the ground under its feet), and hearing a mob's cry, a door and a blast from behind a wall. And by `fairplay_scenarios.js`, as the agent runs it: what the model is told, skills that find and walk to only what the bot has seen, the reach guard, the reflex to flee a monster in view, the combat plugin's swings at a monster out of view, model-written code, refusing to act as an operator or in creative mode, and no slash command sent. The reach guard holds the bot to a Bedrock player's reach, 5 blocks to a block and 3 to a mob: a block 4.8 blocks away, past Java's reach, is dug, and one 5.3 away is refused |
| **Mobs' everyday noises** | Made up by the bot itself, as a Bedrock player's game does, since the server never sends a mob's moos and groans: one from each mob it knows of every 8 to 24 seconds, the game's own pace, and as on Java the bot hears those within 16 blocks, with a direction and no position (`everyday_noises.js`). On Java the server sends them, every eight seconds or so |
| **Frostbites, ice balls and Freezing** | Work as on Java. A frostbite that throws holds its ice balls up at its target all the while, which the server says with a flag, and turns to its hands at 3 blocks and back at 5, as on Java. One on a ledge, less than 3 blocks from the bot across the ground, doesn't throw down at it as Java's does. Checked on a server by `mob_scenarios.js` |
| **Ice caves** | The same rules as on Java, measured on a 1.26.71 server. Brittle ice cracks a stage as a player comes to stand on it and one more every 24 ticks, and is gone with the fourth, 3.6 s in; the cracks don't mend, and the ice round the hole cracks as it goes. A hanging icicle breaks off once a light of 5 or more reaches it, after a minute and a half on average at the game's own pace. Which piece holds to the roof is written in the block (`attached_bit`): the root has it in an ice cave the world made and in one set by hand, and a root set by a command without it falls too. Checked by `legs_scenarios.js` (15 to 15c) and `survival_scenarios.js` |
| **Creepers** | Works as on Java. A lit creeper is read from its `ignited` flag and heard by its hiss (`fuse`); the creeper reflex backs off from it, and an armed bot finishes a creeper that keeps following with a sprint-hit and a step back, going back in only once its fuse has run down. Checked on a server by `threat_scenarios.js`, where a stone sword killed a following creeper in four hits with no blast and no damage |
| **A chunk still arriving** | Bedrock sends a chunk in sections, and never sends one that is all air. Until a section arrives the bot takes it for air, as mineflayer does, so for a moment after a chunk loads the bot can see through a part of it that isn't there yet |
| **A place left and come back to** | A Bedrock client is meant to drop the chunks its server stops keeping up to date for it. The library keeps them, so the bot's world goes on holding a place the bot has left as it stood then. Back in sight of it, the bot sees it that way until the chunk arrives again, about a tenth of a second, and world memory, looking in that moment, takes what changed meanwhile for something it watched change: a chest taken while the bot was away may not be told as news |
| **World memory** | Works, with the limit in the row before. Checked on a server by `memory_scenarios.js`, as the agent runs it: what is in view is remembered and what is buried is not; doors, beds, chests and fields are remembered as the things they are, under Bedrock's names, a double chest as one; a door out of sight is known as it was last seen; a chest opened and walked away from is recalled with what was in it and the way back; the trail, saved places, what a sign says, and the changes found after a minute out of sight, told once; memory saved to disk. Each world has its own memory, named by a hash of the seed the server sends |
| **Standing in the middle of a block** | After a walk the bot may stand up to a third of a block off the middle. On Java the pathfinder moves the bot there in one go when it stops; a Bedrock server refuses that move, and has the last word on where a walk stopped up to a second later. Before the bot digs the block under its feet (as `digDown` does), it steps to the middle of its block, so it drops into the hole it digs. Nothing else is known to need the middle |
| **Coming back after dying** | Works, with the death screen on or off. Checked on a 1.26.60 server with the world's `doimmediaterespawn` rule off: the bot came back from every one of 80 deaths, by the console's `kill`, by a fall, by two deaths in a row and in a fight with zombies. `bedrock_fight_arena.js` still turns the rule on and heals the bot at 4 health, counting that round as lost, so that a round is not spent waiting on a death |
| **Block and state names in cheat mode** | Bedrock names some blocks and most block states its own way (a stair's `upside_down_bit` where Java has `half`). Mindcraft's lists of blocks are in Java's names, and each check against one asks the [edition seam](edition-seam.md) for the Java name of the block in front of the bot, so `placeBlock` builds over a thin layer of snow (`snow_layer`) and not over a block of snow (`snow`), and the checks for water and lava (in `digDown`, `breakBlockAt` and the reflex that keeps the bot alive) take Bedrock's `flowing_water` and `flowing_lava` for water and lava too. What is left: with fair play off and cheat mode on, `placeBlock` writes its `/setblock` line in Java's terms for a block that faces a way (a torch on a wall, a lever, stairs, a door's top half, a bed's head), which Bedrock writes another way. Not tried; fair play keeps cheat mode off |

## Quirks Worth Knowing

Seen on a Bedrock Dedicated Server (1.26.63) and the adapter, and left as they are. None needs a fix here;
they are written down so nobody looks into them again.

- **The server doesn't hold players to reach** by default: it accepts digging from about 10 blocks away,
  opening a trapdoor from 7 and a hit from 6 (it doesn't check attack range unless told to). Set to enforce
  it with no tolerance, it refuses hits past 3. Fair play holds the bot to 5 blocks for blocks and 3 for
  hits by itself, on either edition.
- **Running water and lava are named `water` and `lava`,** with how far they have run in the `liquid_depth` state. The
  game data also has `flowing_water` and `flowing_lava`, but the server sends neither: not for a stream or a lava
  flow in a natural world, nor for one that is just spreading (1.26.71).
- **The adapter's `updateSign` is ignored** unless the server opened that sign for the bot first. No skill
  writes signs.
- **The game data calls three calm mobs hostile.** The kind of a Bedrock mob comes from its behavior files, where the
  sulfur cube, the camel husk and the zombie horse count among the monsters a world may spawn. None of them
  attacks, and `src/agent/library/mobs.js` keeps the bot from taking them for enemies.
- **More hostile mobs are about than on Java, by day above all.** On the same seed, at the same four spots and the same hours,
  the open within 48 blocks of a player held 8 of them at night where Java had 3 or 4, and 4 in the morning (from 1000 to 3000
  ticks) where Java had none most of the time: creepers, drowned, skeletons and spiders that outlast the sunrise. Within 24 blocks
  there were five times as many at night. Counted over caves and all, the two come out even, at 15 to 19: Java's are mostly
  underground. It is how each game spawns them, so a bot on Bedrock meets about three times as many
  (`tests/live/mob_count_probe.js`, 1.26.71).
- **mineflayer warns that 1.26.70 is untested.** It works, and so does 1.26.71.

## Testing

`npm test` covers how the bot is started (`tests/bedrock/bedrock_connect.test.js`), that the installed
libraries work together (`tests/bedrock/bedrock_stack.test.js`), fair play's sight and hearing on Bedrock game
data and chunks (`tests/bedrock/bedrock_edition.test.js`), world memory there (`tests/bedrock/bedrock_memory.test.js`),
chest sorting's moves and double chests (`tests/bedrock/bedrock_storage.test.js`), and that the sandbox for
model-written code can be set up once the connection's libraries are loaded
(`tests/bedrock/bedrock_lockdown.test.js`). None needs a server.

The live tests need a real one. Each script starts its own, as the Java scripts do: a throwaway server in
Docker with a fresh flat world, removed when the script ends ([A Throwaway Server](#a-throwaway-server)).
So they need Docker, and nothing to set. They make no model calls, and print one line of JSON for each step:

```bash
node tests/live/fleet.js --suite=bedrock               # every script in the suite, both views, side by side
node tests/live/smoke_scenarios.js --edition=bedrock   # one script: the layer under the skills
node tests/live/skills_scenarios.js --edition=bedrock --only=useDoor,goToBed   # only the scenes whose names start so
node tests/live/bedrock_fight_arena.js                 # how well the bot fights, measured (not in the suite)
node tests/live/bedrock_routing_head_to_head.js        # long trips, four ways, measured (not in the suite)
```

Every script in the suite is one set of scenes for both editions: it runs on a Java server by default and on a
Bedrock one with `--edition=bedrock` (or `MC_TEST_EDITION=bedrock`, which `fleet.js` sets). The `README.md`
table says what each checks. `tests/live/stage.js` gives a script its server, its bot's settings and the console
lines that differ between the editions (a block with its states, a door, a bed, a mob held still, a grown mob, a
villager with a job, a creeper lit, an effect, an item dropped on the ground, a stack put in a chest and what a
chest holds, a sign written, a stretch of the world kept loaded while a scene is built beyond the server's
reach), and both flat worlds have the ground at the same height, so a scene is written once. What is particular
to Bedrock in each:

- **`smoke_scenarios.js`** joins through the repo's own start-up code and checks what every skill leans on:
  game data, seeing blocks, chat, walking, digging, picking up, placing, a chest, crafting, the off-hand, standing on scaffolding. It is the first
  script of each edition's suite, and stops at the first step that fails.
- **`skills_scenarios.js`** calls each stock skill the way the agent does, with fair play off, and checks
  the world afterwards. A second bot joins for the skills that need another player. Two scenes, the one
  with a monster and the one where the bot gets hungry, set the difficulty to normal and back to peaceful.
- **`villager_scenarios.js`** summons a cleric, a second grown villager, one with no job and a child, each
  in a pen, and checks the job, level and age the bot reads for each, `!entities`, that the child is
  refused, and a trade with the cleric from showing its trades to the goods arriving.
- **`fairplay_perception_smoke.js`** builds a scene on a platform in the air (a
  buried diamond, a sealed chest, a cow walled in and one behind glass, dirt under the floor) and checks that
  fair play's perception knows only what is in view, though the server sends the bot all of it. A door sealed
  in stone is opened and a creeper set off in a sealed cell, to hear both, and the hidden cow is walled in to
  hear it cry out.
- **`memory_scenarios.js`** puts a door, a bed, a double chest, a crop and a
  sign on such a platform and installs world memory with fair play, the way the agent does. It checks what
  memory kept (each thing as one thing, under Bedrock's names, nothing buried, and the door as it was once
  the bot is walled in) and what the bot is told: the chest it opened and walked away from, recalled with
  what was in it and how far it is; the trail it walked back there; a place it saved and one it was only told
  of; what the sign says; and, after a minute boxed in where it can see nothing, the hut that went up and the
  chest that went away, told once. Then that memory is saved and that no command was sent. The sign's text is
  written by the bot's own hands, as a player writes one: a Bedrock console can't write on a sign.
- **`fairplay_scenarios.js`** installs fair play the way the agent does, with
  world memory, and runs Mindcraft's real skills and reflexes on such a platform: diamonds buried in rock and
  one in view, a chest in a sealed room, a zombie held still behind a wall. It checks that the bot finds and
  digs only what it has seen, can't open the chest through the wall, reaches a block as far as a Bedrock
  player does and no farther, flees the zombie only once it sees it, never hits one it can't see, runs
  model-written code that sees no more than it does, refuses to act while an operator or in creative mode, and
  never sends a command. A Bedrock console can't summon a mob without its wits, so each mob is held still by
  slowness at its strongest.
- **`threat_scenarios.js`** and **`mob_scenarios.js`** are the threat reflexes' scenes. On a Bedrock server a
  creeper is lit with the game's own start-exploding event, so its
  fuse is the game's second and a half, it hisses, and its blast is a real one; mob griefing is turned off so
  that it breaks nothing. Two mobs are set on the bot in the same moment by summoning them while it is in
  creative mode, and hostile mobs are cleared by switching to peaceful, since a console line can't name them.
  What the scenes read off the server there: a lit creeper's `ignited` flag, nothing of a zombie's target or a
  skeleton's aim (so the edition seam goes by the mob's kind and where it faces), and the side a hit came from
  as the push the server gives the bot.
- **`stow_scenarios.js`** puts things away and fetches them in a
  storage room of the bot's own chests, a shared one, a player's and one nobody has claimed. On Bedrock a
  move between a chest and the bot is an item stack request, and part of a stack moved slot to slot goes
  whole, so a part goes by count. A sign's text is a player's to write there, and the console can't, so the
  stage has the bot write it by hand.
- **`storage_scenarios.js`** installs chest sorting with fair play and
  world memory, fills containers from the console and has the bot sort them: a chest of part stacks, a full
  chest of twenty kinds, and a chest, a double chest, a barrel and a trapped chest sorted together; then a
  room several players share, where a sort touches only the chests it was approved for; then one chest and
  one barrel named by where they are, taken from and put into. On Bedrock a move in a chest is an item
  stack request, a double chest is two chests that paired by standing side by side, and a barrel's slots go
  by a name of their own. A Bedrock console can't read a container back, so the stage opens each with the
  hands the bot joined with, round whatever fair play and world memory wrapped them with: what a container
  shows as it opens is what the server says, and the bot learns nothing from the look.
- **`smelting_scenarios.js`** installs smelting with fair play and
  world memory: glass from sand and coal, with the bot finding its furnace again while it burns (a burning
  furnace is another block on Bedrock, `lit_furnace`); fuel made of logs; a furnace in use left alone for a
  free one; one sealed in stone not known; the bot's own furnace placed and picked back up; a furnace
  cleared; a smelt stopped half way and gone on with; a furnace loaded and left, and collected; and lava from
  a lava cauldron (Bedrock's one cauldron block, read through its states), with the empty bucket for it in the
  bag, in the bot's own chest, or on its shelf; fuel that is only in the furnace; a bag too full for what is done; a stop just as the furnace
  opens; iron swords melted down; sand shared between a row of three furnaces; raw iron taken
  to a blast furnace over a nearer furnace, and raw beef to a smoker, each in half a furnace's time.

- **`mining_scenarios.js`** runs `collectBlocks`' own skill, run as an action, on a trunk four
  logs high, a log overhead, iron ore in view and buried in stone, obsidian, a dig stopped part way and asked
  again, a pickaxe enchanted from the console, and sugar cane, then the iron smelted. Bedrock's sugar cane
  block is `reeds`, and collecting takes the edition's own block names, so that is what the scene asks for
  there.
- **`agent_scenarios.js`, `live_settings_scenarios.js`, `narration_scenarios.js`, `conversation_scenarios.js` (four agents) and `storage_agent_scenarios.js`** start the whole agent
  on the server, on either edition: the MindServer and an agent's own process (`node main.js`), answered from
  recorded model replies, so they make no model calls (`--live-model`, on `agent_scenarios.js` and `storage_agent_scenarios.js`, asks a real
  model, which is paid for). The agent's player belongs to another program, so the scene is built from the
  console, and what has to be read back from the world (the torches the agent placed, what a chest holds) is
  read by a second player of the script's own, waiting in a pit under the floor where the agent can't see it
  (`tests/helpers/whole_agent.js`). `fleet.js` hands each run a MindServer port of its slot's own.
- **`bedrock_fight_arena.js`** measures the fight rather than checking it: the same rounds and kits as
  `fight_arena.js` on Java (zombies, skeletons and spiders against bare hands up to an iron kit), each run
  several times, with wins, time, damage and swings per kill (`--runs`, `--only`, `--kit`, `--out`). A
  zombie is summoned with the event that makes it an adult. It is a yardstick for changes to how the bot
  fights, so the suite leaves it out. It changes the world's rules for its run (the bot keeps its
  inventory, respawns at once) and puts them back when it ends; on a server `BEDROCK_TEST_HOST` names, if it
  was killed before that, start the other scripts on a fresh world.
- **`bedrock_routing_head_to_head.js`** measures long trips over natural land, the same routes and the same four
  contenders as `routing_head_to_head.js` on Java (`--contender`, `--routes`, `--runs`, `--map-port`, `--out`). Its
  server makes a world of normal terrain from the routes' seed, with a view distance of 10, and a new server takes its
  place before each trip, so every trip starts on the land as it was made. Pointed at a server of its own
  (`BEDROCK_TEST_HOST`), that server must play such a world, and `BEDROCK_TEST_RESET` must be a command that puts
  it back as it was made and starts the server again, run before each trip. Mindcraft-CE's
  chunk feed reads Java's chunks only, so on Bedrock the map is fed by a stand-in that reads every loaded chunk
  through the edition seam (`tests/helpers/loaded_feed.js`). A yardstick, so the suite leaves it out.

A step marked as a known gap reports what happens and never fails the run, and when it starts passing
the output says so. `tests/live/bedrock_fixture.js` explains each variable.

**Never point them at a world you care about.** They dig, build, hand out items, clear inventories,
summon and kill animals and a zombie, change the time and the difficulty, and turn off mobs spawning by
themselves.

### A Throwaway Server

Each script starts a Bedrock Dedicated Server of its own, as the Java scripts start a server from a jar
(`tests/helpers/bedrock_server.js`). Mojang ships that server for Linux (x86-64) and Windows only, so it runs in
Docker, in the [itzg/minecraft-bedrock-server](https://github.com/itzg/docker-minecraft-bedrock-server) image:
Docker Engine on Linux (WSL included), or Docker Desktop on a Mac. Starting one accepts Minecraft's end user
license agreement, as running any Bedrock server does.

- **A fresh world every script.** A flat survival world, peaceful, offline, cheats on for the console, on the
  Bedrock version the tests last passed on: no run sees what another built or changed.
- **Its own ports.** Each server takes two ports next to each other, picked at random between 20000 and
  29999: the game port, over TCP and UDP, and the one after it for the connection itself (`server-udp-ports`).
  They listen on 127.0.0.1 only. Scripts can run side by side, on one machine or several.
- **Downloaded once.** The server program is downloaded the first time, into a Docker volume of its own
  (`mindcraft-bedrock-server-<version>-<platform>`), and copied into each new server as it starts. A server is
  up in a second or two on a Linux machine, and a few seconds on a Mac. `docker volume rm` that volume to
  download it again.
- **Gone when the script ends,** however it ends: the container and its world are removed. One left behind by
  a script that was killed outright is removed by the next start on the same machine.
- **On an Apple silicon Mac** the server runs under Docker Desktop's x86-64 emulation, and all the Bedrock
  live tests pass on it. `BEDROCK_TEST_PLATFORM=linux/arm64` picks the image's arm64 build instead, which runs
  the same x86-64 server through Box64; timed with the turning scenes, it was no faster. If `docker` isn't
  on the PATH, the scripts look for it where Docker Desktop keeps it; `BEDROCK_TEST_DOCKER` names it otherwise.

**A server of your own.** To point the scripts at a server that is already running, on this machine or another,
set `BEDROCK_TEST_HOST` (the variables are explained in `tests/live/bedrock_fixture.js`); the scripts then start
none. `tests/live/bedrock-server/` holds one ready to start, with the same settings:

- `docker-compose.yml`: `docker compose up -d` in that folder starts it and `docker compose down` stops it. The
  world goes in `data/` beside it, which git ignores; delete that folder for a fresh world.
- `console.sh`: types one line into that server's console, for `BEDROCK_TEST_CONSOLE`.

From the repo's root:

```bash
docker compose -f tests/live/bedrock-server/docker-compose.yml up -d
export BEDROCK_TEST_HOST=127.0.0.1 BEDROCK_TEST_PORT=19132
export BEDROCK_TEST_CONSOLE=tests/live/bedrock-server/console.sh
node tests/live/fleet.js --suite=bedrock
```

With `BEDROCK_TEST_HOST` set and no `fleet.json`, the fleet runs the scripts one at a time on that server, since
runs sharing a world would meet each other's builds.

It listens on 127.0.0.1 only, on game port 19132. `BEDROCK_TEST_HOST` and `BEDROCK_TEST_PORT`, set when it
starts, move it: for tests run from another machine, start it with `BEDROCK_TEST_HOST` set to the IP address
they will reach this machine at, and give the tests `BEDROCK_TEST_CONSOLE="ssh <that machine> docker exec
bedrock-test send-command"`. The scenes send hundreds of console lines, and ssh's connection sharing (`-o
ControlMaster=auto -o ControlPath=<a short path>/%C -o ControlPersist=120`) about halves the time each one
takes. The image's own `send-command` doesn't work under emulation on a Mac (it looks for the server's own
program, and there every program in the container is the emulator); `console.sh` finds the server by its
command line instead, and a throwaway server's console does the same.

`BEDROCK_TEST_CONSOLE` is split on spaces, so give the console a path that has none. The relative path above has
none, even when a folder above the repo does.

The console line may pass through a shell on its way, so the tests only send lines made of letters, digits,
spaces and `_ . : -` (and what a block state or a selector needs), and write coordinates out in full.

**If the computer sleeps during a run,** Docker Desktop's clock falls behind, and every join after that fails
with "jwt expired". Wait for its clock to catch up, then run again.

**Summoning on the server isn't exact.** A villager's job can't be named: the server has five events that
make a grown villager with a job (`summon villager ~ ~ ~ 0 0 minecraft:spawn_cleric`, and the same for
`librarian`, `butcher`, `armorer` and `farmer`), and only the cleric's always gives that job; each of the
others picks among a few (a farmer's gives a farmer, fisherman, shepherd, fletcher or mason);
`minecraft:become_unskilled` gives a grown villager with no job. So the scenes trade with a cleric, and
`stage.js` lists the jobs each event can give. A plain `summon sheep` makes a lamb one time in twenty, so the
scenes use the `spawn_adult` event.

### When Several Scripts Fail at Once

This is about a server `BEDROCK_TEST_HOST` names, which keeps its world from one script to the next; a
throwaway server's world is fresh every time. A player joining for the first time is put above whatever stands at the world spawn, and the scripts build their
scenes where the bot then is, most of them 40 blocks above it. Whatever is left standing there lifts every later
spawn and the scenes with it: a scene from a run stopped part way through, or something built by hand. Once
the scenes run into the top of the world, several scripts fail at once while building them: a buried block the
bot was never sent, a chest it can't find, a walk that comes up short.

`node tests/live/bedrock_spawn_check.js` prints, layer by layer, what stands above the flat ground within 32
blocks of the spawn. With `--clear` it fills that space with air from the console, and then looks again. It
does so only on a flat world like the one above (grass at y -61), and stops without changing anything on any
other.

Such a world is shared between runs, so each script starts by putting back what it can from the console
(`freshStart` in `bedrock_fixture.js`): the game's default rules (a script then changes what it needs for its
run), peaceful, noon, its bots in survival with empty hands and no effects, and each bot back down on the
world's own ground if a run left it standing on something built. That keeps a rule, an inventory or a position
one run left behind from failing the next. The script that builds a floor of its own (the arena)
takes it away when it ends, the bot first brought back down. What a run stopped part way through
built stays; for that, `bedrock_spawn_check.js --clear`, or a fresh world (stop the server, delete or move its
world folder, start it again).

### When the Server Goes Quiet

Now and then the bot's connection goes silent part way through a run, with no error and no disconnect: the
bot hears of nothing more, so a block set, a mob summoned or an item given never reaches it, and every scene
after that fails as if the bot or the server had done nothing. The server drops the bot some time later. The
fixture keeps the time of each bot's last packet: a line `{"connection":"quiet",...}` in the log says when a
bot heard nothing for over 5 seconds (the server sends something every fraction of a second, 300 ms apart at
most in a normal run), a failed step says so in its `connection` field, and each summary gives the longest
silence each bot met (`longestQuietMs`). A failure with that note is the connection's, not what the step
tests: run the script again.

## Where Things Are

| | |
|---|---|
| `src/agent/bedrock/connect.js` | Starting a Bedrock bot: the options, the server's key, what is left out, the game data the rest of the code reads |
| `src/agent/bedrock/eating.js` | Eating when hungry. The plugin that does it on Java can't be loaded on Bedrock, so this does the same with the same switches |
| `src/agent/bedrock/edition.js` | Bedrock's answers to the [edition seam](edition-seam.md)'s questions: how Bedrock numbers block states (by hash), lays out a chunk, sends sounds and operator rights, pairs a double chest, keeps a sign's text and a mob's age, and moves a stack |
| `src/agent/bedrock/builder_props.js` | A Bedrock block state's properties under Java's names, for the building tools: what a stair's `weirdo_direction` or a slab's `minecraft:vertical_half` is called on Java |
| `src/agent/bedrock/names.js` | Bedrock's names for blocks and states in Java's terms, so world memory knows a Bedrock bed or door for what it is. Memory itself keeps Bedrock's names |
| `src/agent/bedrock/item_tags.js` | Which items a Bedrock recipe means by a tag ("any planks"), which the server doesn't say |
| `src/agent/bedrock/everyday_noises.js` | The moos and groans of the mobs about, which a Bedrock client makes up by itself |
| `src/agent/bedrock/window_moves.js` | Moving a stack in an open chest, one item stack request a move, for chest sorting |
| `src/agent/library/place_clear.js` | Loaded by `initBedrockBot` too, with Bedrock's click lag: a block the bot places under itself in mid-jump (building a pillar) waits until the jump will have carried its feet clear of that cell by the time the click goes out, which on Bedrock is about three ticks after the placing is asked for (it looks at the point it clicks and pauses first). A server won't put a block inside a player, and the pathfinder places while the bot's body still fills the cell. A bot standing beside the cell with its side in it steps back out of it first |
| `src/agent/bedrock/lockdown_ready.js` | Loads a library the connection uses before the connection does, so that the sandbox for model-written code can still be set up afterwards |
| `src/agent/bedrock/drawn_state.js` | Which Java block state a Bedrock state is drawn as, for the browser view |
| `src/agent/bedrock/java_shapes.js` | Where the adapter hands back something of another shape than mineflayer does on Java, the Java shape is put back, once, on the bot. Today: a biome read as its number, an opened chest, recipes, a click on a block, a villager's trade window, a step to the middle before digging straight down, and letting go of every key (through `setControlState`, as on Java, so that an action the agent stopped can't let go of the keys of the one after it). A plain mistake in the adapter is fixed in the adapter and offered upstream; it is put right here only until the pinned adapter has the fix |
| `tests/bedrock/*.test.js` | Unit tests, no server |
| `tests/live/bedrock_fixture.js` | Where the live tests find their server, and how they report |
| `tests/helpers/bedrock_server.js` | The throwaway server each script starts, in Docker |
| `tests/live/stage.js` | What a live script written for both editions asks for instead of a console line: its server, its bot's settings, and the lines that differ between the two consoles |
| `tests/live/bedrock_spawn_check.js` | What stands at the world spawn, and clearing it |
| `tests/live/bedrock-server/` | A server of your own to run them against: its Docker Compose file and a console that works under emulation |
| [core-hooks.md](core-hooks.md#hooks-for-bedrock-edition) | The edits to inherited files, and the libraries pinned |
