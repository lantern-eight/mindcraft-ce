# World Memory

World memory lets the bot remember the world the way a player who has been there does: what it saw and
where, what was in the chests it opened, where its base is, the ways it has walked, and whether a place
is as it left it.

Without it, the bot remembers nothing out of view. With it, the bot can answer "where is the iron?",
walk back to "the base" by the way it came, and say "two chests are gone" when it comes home.

- [Turning It On or Off](#turning-it-on-or-off)
- [What the Bot Remembers](#what-the-bot-remembers)
- [What the Model Can Ask](#what-the-model-can-ask)
- [Finding the Way](#finding-the-way)
- [Noticing Changes](#noticing-changes)
- [Is It Fair?](#is-it-fair)
- [The Map](#the-map)
- [Speed and Size](#speed-and-size)
- [Known Limits](#known-limits)
- [For Developers](#for-developers)

## Turning It On or Off

World memory is **on by default**. To turn it off, in `settings.js`:

```javascript
"world_memory": false,
```

It works with `fair_play` on or off. Either way it records only what was in view: it sees through
[perception](perception.md), which never sees through a wall. With fair play on, memory sees as fair play does (its
field of view and rules of sight). With fair play off, it sees all round the bot, as nothing then turns the bot
to look, and only memory's eyes are on: the bot's searches, reach and commands are the stock bot's, and what it
remembers adds to them. With `world_memory` off, nothing here runs:
the bot knows only what it touches and sees now, has no `!recall`, and every walk is planned afresh.

Memory is kept per world and dimension, under `bots/<name>/memory/`. The Nether never mixes with the
overworld, and one world's base is never looked for in another. A world is known by its seed, as the server
shares it, not by the server's address, so a world opened to LAN keeps its memory though it gets a new port
every session. Java Edition 26.4 stopped sharing the seed: there a world is known by its spawn point and the
server's host name or IP address, and where the spawn point is 0, 0, as in every flat world, by its port as well. So on
26.4 a world is a new one to the bot after `/setworldspawn`, or when it is reached at another host. The
`world_id` setting names a world instead, whatever the version; a server that hides its seed is told apart by
its address. To keep what a bot remembers of a world that moves from 26.3 to 26.4, set `world_id` to the
number in the name of its old memory folder: `-2016097814478765183` for `world_-2016097814478765183_overworld-...`. Memory saved by an older version, which went by the address, is carried over the first time
the bot is in that world again, and the old folder is left as it was. Deleting the folder makes the bot
forget.

## What the Bot Remembers

| Layer | What it holds | Example |
|---|---|---|
| **Cells** | Every block the bot has seen, exactly, in 16-block cubes | "sand, 30 blocks north" |
| **Things** | Single objects a player uses, with their state and when they were last seen: containers, workstations, doors, beds, signs, portals, spawners, ores | "an oak door, open, seen an hour ago" |
| **Contents** | What was in a container, taken when the bot opens it and again when it closes it. A shelf has no lid: what stands on it is taken whenever its front is in view, and a shelf seen only from behind, beside or above is one of unknown contents | "chest: iron_ingot 30, bread 6". With chest sorting on, `!recall` adds whose a chest is, from its chest book: a player's, the bot's own, shared, loot, or `unclaimed` |
| **Fields and herds** | Per area: how many plants of a crop and how many were ripe; which animals and how many, sheep by color | "wheat x12, 5 ripe", "cow x4", "sheep x3 (2 white, 1 shorn)". With farming on, `!recall` adds whose a field is, from its field book |
| **Trail** | Where the bot has walked, as spots joined by links it can route over and walk again | "about 40 seconds on foot by a way you know" |
| **Places** | Sites it found (things a player uses, close together), villages among them, spots it was told the name of, places a player told it the position of, and ways into a cave | "the base: chest 4, furnace 2, red_bed 1" |
| **Changes** | Short notes for when a place is not as it remembers it | "Gone: chest 2. New: oak_planks 42" |

How it behaves:

- **Memory is a belief, not the truth.** A chest emptied while the bot was away is still remembered full
  until the bot opens it again. A furnace someone removed is still "there" until the bot looks.
- **A double chest, a bed and a door are each one thing,** as they are to a player.
- **Something seen to be gone is marked gone, not deleted,** so the bot can say what used to be there.
- **A place needs no one to save it.** Chests, workstations, beds, doors and signs close together become
  a site as soon as they are seen. It can be named later, by the model or a player.
- **Saved places move in.** `!rememberHere` and `!goToRememberedPlace` work as before, and a name saved
  that way is now a place.
- **What a player tells it is kept apart from what it saw.** See [Places a Player Told It Of](#places-a-player-told-it-of).

## What the Model Can Ask

The model never sees the store. It asks short questions and gets short answers, so the prompt stays small
however much the bot remembers.

| Command | What it does |
|---|---|
| `!recall(what)` | What the bot remembers, nearest first. `what` can be a block type (`sand`, `iron_ore`), a kind of thing (`chest`, `door`, `bed`, `containers`), an item (`iron`, answered from the containers it opened and the shelves whose fronts it saw), an animal (`cow`), a crop (`wheat`), a place name, `village`, `cave`, or `changes` |
| `!places` | The places it knows, nearest first, and what is at each |
| `!namePlace(name)` | Names the place the bot is standing in. A place that already has a name keeps it, and the new name is a spot of its own beside it |
| `!rememberHere(name)`, `!goToRememberedPlace(name)` | As before, now kept in world memory |
| `!rememberToldPlace(name, where)` | Remembers a place a player gave the position of: `"300 64 -120"`, or `"300 -120"` when they gave no height |
| `!goToPlace(name)` | Walks to any place it knows by name: found, named or told. A name it doesn't know is answered with the three nearest places it does, named or not, and what is at each |
| `!forgetPlace(name)` | Forgets a told place it hasn't seen, when a player takes it back. A name it doesn't know is answered as `!goToPlace` does |

An answer says where, how far and which way, how long ago, and, when the trail joins the bot to the spot,
how long the walk is:

```
IN CONTAINERS YOU LOOKED INTO
- chest at 4, 70, 0: iron_ingot 30 (looked 10 minutes ago), 18 blocks east, about 4 seconds on foot by a way you know
```

Ore and plain blocks are told by the place: each line is a vein, a wood or a stretch of sand, with how many of its blocks the
bot has seen and where the nearest of them is. So five lines are five places to go to:

```
REMEMBERED iron_ore (nearest first)
- iron_ore x4 at 14, 44, -96: 222 blocks west, seen 2 hours ago
- iron_ore x2 at -14, 102, 70: 331 blocks south-west, seen 40 minutes ago
- and 11 more farther away
```

Two blocks belong to one vein when they are at most three blocks apart to any side, since rock hides the ones in between. An
ore's deepslate form is the same ore.

With fair play on, searches such as `!searchForBlock` use the same memory, for every kind of block.

### Home

"Home" and "base" are where the bot lives, whether or not anyone gave them a name. A place saved by either name is it, always.
With none saved it is worked out from what the bot set up itself, and for itself: a chest, a furnace and a bed, two of them at
least, within 24 blocks of each other. So `!goToPlace("home")`, `!goToRememberedPlace("base")` and `!recall("home")` have an
answer, and every part of the bot that asks where home is has the same one: the [lines about how things
stand](brain.md#how-things-stand), [the word at nightfall](nights-and-deaths.md#at-nightfall) and
[storing valuables](storing-valuables.md).

- **Of several such spots it is the one used last:** where the bot last set something of it up, opened it or slept in it. Seeing
  it counts for nothing.
- **An old camp is no home.** One the bot has not used for three days of the game, while it used things of its own elsewhere, and
  one it has since moved its bed away from, is none. Then the bot has no home, and says so.
- **What a player had it build is theirs,** and a chest it found is nobody's home.

### What a Search Adds

A search looks only so far, and animals wander, so a mob is searched for among the ones about now. When it finds none, even
where one was [last seen or heard](fair-play.md#what-changes-for-the-model), its answer says where the bot remembers some, up to three places, at any distance:

```
Could not find any sheep in 48 blocks. You remember 4 at 80, 64, 3: 80 blocks east, seen 10 minutes ago.
```

The bot doesn't walk there by itself: whether to go is the model's to decide. Of blocks and things the nearest come first. Of
animals, the ones most worth the walk do: in plays an animal seen two minutes ago was still about six times in ten, and one seen
an hour ago three times in ten, so a flock seen just now goes before a nearer one from this morning. A flock within 12 blocks
is left out, having just been looked for, and one whose spot the bot sees empty is forgotten. Items are told with the chest or
furnace the bot saw them in, and only of chests it may take from, under [good-neighbor rules](good-neighbor.md).
`!searchForEntity`, `!searchForBlock`, `!attack`, `!collectBlocks` and `!useOn` say it. So do crafting and smelting without a table
or a furnace near, a recipe that lacks something, the composter, trading, and the chest commands. What the bot lacks is answered the
same way: the thing it was to place, wear, eat, hand over or use, the right tool for a block, what to smelt and the fuel for it, the
seeds and the hoe for a field, what a building plan takes. Any skill or module can: see [For Developers](#for-developers).
Of a block, only places past the range the search looked in are told, and of a chest, whose it is.

### Places a Player Told It Of

Players tell each other where things are: "the village is at 300, -120", read off the debug screen or a
minimap. The bot can remember that with `!rememberToldPlace`, and walk there with `!goToPlace`. But it
hasn't seen the place, so until it does, the place is kept apart from everything it saw:

- **It is listed as told,** with who said it, when, and the position as it was said: `"village" (told by
  Steve 2 hours ago, not seen yet) at 300, ?, -120: 323 blocks east`.
- **Nothing seen joins it or is filed under it.** A chest seen beside it starts a site of its own, and a
  change seen there is not noted against it.
- **A name the bot gave something it saw keeps it.** Told a place under that name, the bot says so and
  saves nothing.
- **Only a player can tell.** When the bot is acting on its own idea, the command refuses, so the model
  can't make up a place and call it told.

**It becomes a place like any other once the bot sees the spot,** by the same sight test as everything
else in memory: after each look-around, a told place within 24 blocks counts as seen when memory holds
the cells there. When no height was given, the bot must be within 16 blocks across the ground, and the
highest block it saw in that column gives the height. The model hears of it once, in passing:

> Seen "village", which Steve told you of, at 300, 71, -120. It is the site where you saw chest 2, red_bed 1.

If the bot had found a site there with no name yet, the site takes the told name. If the site already
has one, the told place stays a spot of its own beside it. A spot the bot had seen before it was told
is confirmed at once. Seen means the bot has looked at the spot, not that what the player said about
it is true.

A told place with no height is walked to by its x and z; `!goToRememberedPlace` needs a height, so
`!goToPlace` is the way there. A player who takes a told place back can have the bot forget it with
`!forgetPlace`; a place the bot has seen stays.

#### Shared Waypoints

Map mods let a player share a waypoint as a line of chat. Xaero's Minimap posts
`xaero-waypoint:Base:B:268:64:-160:6:false:0:Internal-overworld-waypoints`, and JourneyMap
`[name:"Base", x:268, y:64, z:-160, dim:minecraft:overworld]`. A chat message that is one of these and
nothing else is a player telling the bot where a place is, so `src/agent/memory/waypoints.js` saves it as a
told place at once, with no model call to read it. The bot answers in a line of chat (`Got it, Steve: "Base"
at 268, 64, -160. I haven't seen it yet.`), and the model hears of it once, through the change notes.

A waypoint for another dimension goes into that dimension's own places, since each dimension keeps its own
memory: a Nether fortress shared in the Overworld is listed when the bot is in the Nether. A message with
anything more than the waypoint goes to the model as before, and the model can save it with
`!rememberToldPlace`. With world memory off, every message goes to the model.

## Finding the Way

Without world memory, a long walk is planned over blocks, and when that runs out of thinking time the
bot digs in a straight line at the target. With it, **a trip to somewhere the bot has been follows the
way it walked**: out of the cave by the tunnel, round the hill, through the door.

Nothing new to ask for. Every command and skill that walks does this by itself.

- **It follows the trail in hops.** Each hop goes to the farthest spot ahead it can reach **without
  digging or placing anything**. The trail is ground the bot crossed, so needing to dig means the way
  has changed.
- **It cuts corners it can see.** Where the way doubles back and a later part is close and walkable, it
  goes straight there.
- **A small drop is a ledge on the way back.** Nobody jumps up a two- or three-block step it hopped down,
  but a player walks along it and finds a step up. So the way back up a drop of up to 3 blocks is kept, at a
  price (about 15 seconds of looking), and the hop up it gets more time to find that step. Where there is
  none near, that way up is set aside for a while, with nothing said: the bot only ever came down there. A
  higher fall is one way only. A slope the bot has walked up is preferred to any ledge.
- **Where the trail stops joining, it is followed as far as it does.** A way there that went down a cliff
  has no way back up it: the trail is followed back to the cliff's foot, when that is a fairly direct way
  to get much closer, and ordinary travel finds a way up from there.
- **A bot off its trail heads back to it.** Short of a place it has stood at, with no part of the trail at its
  feet that leads there (it fell down a cliff on the way out, or a stretch turned out blocked), it walks over
  to the part that does, from up to 96 blocks away, and follows it on. Which part counts both the walk over
  and the way on from it, and a way much longer than the straight line is left to ordinary travel: the path
  over to the spot is held to that too, by its real length. It says so:
  "Back on a way you walked before, near ...". A spot it couldn't reach is left alone for a couple of minutes.
- **Ordinary travel finishes the trip.** Where the trail stops short of the target, the rest is planned
  as before. Where the bot knows no way, nothing changes. Ordinary travel plans over the blocks the bot
  remembers too, so a wall it has seen is walked round even where it has never walked.
- **A way walled up since is known before setting off.** Before the first hop, the route is checked
  against memory: where the bot saw someone put a block up across a stretch it walked, that stretch is
  marked blocked and the route planned again round it, rather than found by walking up to the wall.
- **A blocked way is said, once, with what blocks it:** "The way you walked before is blocked near 22,
  70, 2: oak_planks someone built." Only what the bot remembers seeing is named: "gravel that fell in",
  "a shut iron_door", or "something I can't see from here".
- **What happens next depends on whose it is.** A blocker that is natural ground (gravel or sand that fell
  in, a cave-in) gets an ordinary path past it, which may dig, as a player would dig the gravel out; then
  another way the bot knows. A blocker that is someone's, by [good-neighbor rules](good-neighbor.md) (seen
  built, not natural ground, or in a protected area), is not dug past or round: the bot tries another way
  it knows, and **the rest of the trip digs nothing**, ordinary travel included, so it can't tunnel round
  the wall into what was built. If no walk is left, the trip stops there and says so: ask whoever built
  it, or go another way. With good-neighbor rules off, every blocker is handled as natural ground.
- **A stretch that won't plan is checked again before it is called blocked.** The first check is quick; one
  that fails is asked once more with time to think. Past a blocker that may dig, the bot also tries the spots
  a little further along, as a player digs round a plugged stair and joins it lower down.
- **A path past a blockage is a short one.** It may be about half as long again as the stretch of the way it
  stands in for, and a few blocks more. A longer one (round the far end of a wall, under it) is not a way
  back onto the old way, and the trip is left to ordinary travel from where the bot stands. The search looks
  no farther round than such a path can go, so a few blocks that are dear to dig are paid for in good time.
- **A blocked stretch is avoided** for a day, or until the bot walks it again, when the bot remembers what
  blocks it; for ten minutes when it doesn't, since nothing known stands there.

When the trail is used:

| The target | The trail is used |
|---|---|
| A spot the bot has stood at, or within a few blocks of one (5.5 of a crumb: a crumb is dropped every 4, so a walk ends up to that far past its last one, anywhere in the block it was sent to) | Yes, however long the way round is |
| A chest, door or other remembered thing | Yes, to where the bot saw it from |
| Anything within about 20 blocks, over open ground the bot remembers all of | No. The bot just walks there: the nearest spot on the trail may lie behind it. A wall, a drop, deep water or ground it never saw on the straight line leaves the trail in use |
| Somewhere beyond what it has walked | Only when the trail is a fairly direct way to get much closer |
| A spot with a wall the bot remembers between it and the trail | No. Being near through a wall is not a way there |
| A player or animal being followed, or moving away from something | No. Those are left to ordinary travel |
| A way that leads into a [danger zone](threat-reflexes.md#danger-zones) or a [protected area](good-neighbor.md#protected-areas), or that starts inside one the bot stands outside of | No. Ordinary travel goes round it; a way out of one is still followed |
| A way that leads into a place the bot just turned back from (fair play's walk out of a cave it strayed into), or that ends in one | No, for as long as its routes go round the place: the trail it laid going in is the way it gave up, from wherever the bot stands on it. A way that leads out of the place is still followed |

## Noticing Changes

When the bot looks at a place again and what it sees differs from what it remembers, the differences are
gathered into one note per place:

> Noticed at the base: Gone: chest 2. New: oak_planks 42, glass 6.

A note is told once [in passing](brain.md#in-passing), and kept in a short
log that `!recall("changes")` shows. It states what was seen and carries no instruction.

| What the bot sees | Reported? |
|---|---|
| A remembered block is now a different block, or gone | Yes, whichever side it is seen from |
| A block where the bot had seen empty space | Yes: it appeared |
| More of the same kind of block, first seen in the same look (or one that ended up to two seconds before it) and touching one that appeared | Yes, counted with it: it is the rest of the new wall |
| Any other block the bot simply had not seen before | No. It is newly seen, not changed |
| A chest, door or other thing it never recorded, in a place it had looked over on an earlier visit and knows its way about: one with a name, or with something of its own in it | Yes, as "first seen". At a site it only came across, or in a village, there is more to see at every turn, and that is no change |
| What the bot dug or placed itself | No |
| A change that happened while the bot was watching that spot: it had that very cell in view under a minute ago, and standing still in front of it all along counts | No |
| Crops, leaves, grass, snow, fire, water, lava and falling sand changing | No. They change by themselves |

Small differences are dropped as noise: a note needs a thing (a chest, a door) or at least eight blocks.
A double chest, a bed or a door counts once, though it fills two cells.

### What Comes Into View

A player remarks on what comes into view: ore in a cave wall, a village over the hill, lava. So does the bot, once,
[in passing](brain.md#in-passing):

> You came across 12 iron_ore at 31, 52, -7: 14 blocks north, below.
>
> You came across a village at 140, 68, 22: 31 blocks east.

- **The kinds are one list,** in `sight_kinds.js`: ore; sites with chests, beds, doors or workplaces; villages; portals and
  monster spawners; lava; obsidian, amethyst, sculk; rails and cobwebs; the blocks of the structures of the Nether, the End and
  the sea; bee nests, pumpkins, melons and sugar cane; ways into a cave. A line says what belongs to it, how far apart parts
  of one sight may lie, how rare it is, and its words. To have the bot tell of something else, add a line.
- **What lies together is one sight:** a vein, a lava lake, a village. More of it coming into view later is no news, so a bot
  digging along ore or walking through a cave hears of it once. Several sights of a kind share a line: "41 coal_ore in 3
  places, the nearest at 20, 64, 0".
- **It is told once, for as long as memory lasts.** What memory holds some of already, near by, is no news, after a restart either:
  only a house the bot knew is told of once more, when it turns out to stand in a village. Nor is what an answer has just named: of a chest `!lookAround` tells of, the model that reads the answer hears no more, and the
  other one is told in passing.
- **The bot's own blocks are none,** nor is what someone put up where it had looked before: that is a change.
- **It is told as it stands when it is read.** A vein dug out by then is left out.
- **Only what was in view counts,** and only what it is, how many and where. The notes give no advice and wake nobody.

A site is a village when houses stand there (three doors, beds or workplaces that aren't the bot's) and there is a bell or
there are two villagers about. `!places` and `!recall("village")` say so too. It is told of at once. Any other site waits until no more
of it has come into view for eight seconds, and no longer than forty: the first house seen of a village is not told of by itself.

A way into a cave is found by looking in from outside: open cells the bot saw for the first time under natural ground, in
which there is little daylight left, seven blocks or more from the open sky. So an overhang, a hollow or a house is none, and
neither is a tunnel the bot dug. It is kept with the places, as a landmark: `!recall("cave")` lists those the bot has
seen and whether they go down, `!explore` names the ones it came across, and [`!lookAround`](fair-play.md#what-changes-for-the-model)
the nearest three in view.

### Who Changed a Cell

Apart from notes, memory keeps one tag per cell for who last changed it: `placed`, `kept` and `dug` for the
bot's own work, and `built` for a block someone else put there. `placed` is a block the bot put there to take
down again (a pillar, a bridge); `kept` is one it put there to stay (a wall, a chest), and keeps the name of the
player it was built for: the one player plainly behind the action that placed it, as that action started. A cell is tagged `built` when a block stands where
the bot had seen empty space, or in place of a block it remembers, and nothing but a person could have put
it there. That holds whether or not the bot watched it go up, and whatever it is made of: dirt stacked
across a tunnel is built. Blocks that grow, fall, flow, freeze or weather into place are not (crops, trees,
gravel, water, ice, lava meeting water, copper turning green), and neither is the bot's own work. The rest of
a new wall, first seen in the same look (or one that ended up to two seconds before it) and touching a built block of
its kind, is tagged with it. A block
the bot placed is its own only while it stands: once the bot sees it gone, or someone else's block in its
place, the `placed` or `kept` tag goes, and a block set there later is built.
[Good-neighbor rules](good-neighbor.md) leave built and kept blocks alone, and a way the bot remembers walking
that one of them now stands across is a way walled up.

## Is It Fair?

World memory holds only what a player in the bot's place could know:

- **Blocks and things** are recorded only when in view, by the same sight test as the rest of
  [fair play](fair-play.md). Buried ore is never recorded. That is what was on screen, the way the bot
  faced at the time: what is behind it is not recorded until it turns. A turn of more than a quarter of the
  screen starts a new look, as a step does. A look takes a few seconds, done a few milliseconds at a time;
  a turn while one is under way looks again first at the cubes already gone over that the new screen shows,
  so a turn of a second to look at something records it. While the bot stands and looks round it has nothing else to
  do, so the look goes in bigger slices, and the bot turns on when it is done: a tenth of a second, or longer on a slow
  computer.
- **Blocks the body is in** are known by touch, eyes or not: each cell the bot's feet enter is recorded with
  the cells over and under it as it enters it, so a climb up vines or a ladder leaves the way back down
  known.
- **Container contents** are only what the bot saw by opening the container, or for a shelf, by seeing its
  front.
- **The trail** is the bot's own past positions, and a route is made only of spots it has stood on.
  Ordinary travel is held to what the bot has seen as well, but has to guess at what it has not
  ([how the bot plans a route](route-planning.md)). The trail guesses at nothing.
- **A change** is only noticed by looking again.
- **A told place** is only what a player said, and is never treated as seen until the bot has seen it.

It does remember perfectly, which a person doesn't. A player has coordinates on the debug screen and can
write things down; the bot's notes are just more thorough.

## The Map

Mindcraft-CE can use [Cartography](https://github.com/milkucha/cartography-service), a map service that runs
beside the bot (`cartography_enabled`, off by default). The bot sends it the land, and it answers with a terrain
block in the prompt and map commands (`!overview`, `!topography`, `!shoreline` and others). Mindcraft-CE's own
feed sends every chunk the server sends the bot, underground and behind walls too.

Under fair play the map is fed from world memory instead: what the bot has seen, and nothing else. A column goes
to the map when the bot first remembers something in it, and again whenever what it remembers there changes; on
a spawn or in a new dimension, memory round the bot is sent afresh. Cells the bot never saw go as air, so the map
takes a column's ground to be the highest block seen in it, and knows nothing of a column the bot saw nothing of.
The map's list of the chunks it may answer for holds the columns memory knows something of, while they are loaded
round the bot. Memory is a chunk source for Mindcraft-CE's feed (`MemoryColumns`), which still does the queueing,
batching, retries and dimension handling. It offers itself at the feed's own slot, `MAP_SOURCE`, and
`chunkSourceFor` (`src/agent/topography/chunk_source.js`) decides when the feed takes it. With
fair play on and world memory off, nobody answers and nothing is sent at all. With fair play off, the map gets Mindcraft-CE's feed,
as it would without this fork, on Java Edition. That feed reads chunks in Java's shape only, so on Bedrock Edition
the map is fed from world memory whatever fair play is set to, with block names put into Java's, which the map
reads; there the map needs world memory on, and gets nothing without it.

The map's own `!mapRecall` tells what the ground was like at a spot. A spot asked of memory's `!recall` as
`"x z"` is passed on to it whenever the map is on.

A walk routed over the map (`docs/corridors.md`, "With the Map") asks memory three things, at the `ROUTE_MEMORY` slot
(`src/agent/library/points.js`, answered by `route_memory.js`): the named places near its way, to hand the trip back on coming to one the bot hasn't walked
in for half an hour, or has only been told of; whether a bridge it walked across is a place yet, to name it
"bridge near (x,z)" if not, unless it is part of a known place; and nothing more than a log line on how a trip
that stopped short ended. A place's last visit is the last time the trail went through it. The place the trip
set out beside and the one it is going to don't hand it back.

## Speed and Size

World memory is built so it never slows the game.

- **Looking around is spread out.** The bot looks over everything within 24 blocks in slices of a few
  milliseconds, and does nothing while it stands still in an unchanged world. It skips the cubes wholly
  off screen, and looks again when it turns.
- **No model calls.** Recording, routing and noticing changes are plain code.
- **Reading and writing a remembered block** take tens of nanoseconds.
- **Saving** happens once a minute, only for what changed, a few milliseconds at a time.

Measured with the bot standing in a normal world (on one computer; your numbers will differ):

| Where the bot stood | A whole look-around, first time | The same ground again | Slices of work |
|---|---|---|---|
| On the surface | 14 ms | 11 ms | 2, the longest 4.2 ms |
| In a cave | 23 ms | 19 ms | 5, the longest 4.1 ms |
| Inside a house full of chests | 10 ms | 3 ms | 1 |

| Asked of memory | Time |
|---|---|
| The nearest five blocks of one type | About 0.1 ms |
| The text of a `!recall` answer | Under 0.01 ms |
| A route across a trail of 1,000 spots (4 km walked) | 0.5 ms |
| A route across 100,000 spots (400 km walked) | 24 ms |
| Deciding whether one hop can be walked | At most 200 ms, in slices of 10 ms with the game running in between |

On a real server, a trip of 84 blocks round a corridor took 15 seconds along the trail and broke
nothing. The same trip without it took 6 seconds, by digging through the wall.

| Stored | Size |
|---|---|
| One 16-block cube, on disk | 120 to 320 bytes; about 160 on average |
| One cube in memory | 4 KB, for the cubes near the bot |
| A kilometre of new ground walked | Roughly 50 to 150 KB of cells and 25 KB of trail |

Walking the same ground again adds nothing. Cells are kept in small region files (64 blocks a side) that
load only when something asks about that part of the world.

## Known Limits

- **The trail leads only where the bot has been.** To a spot it has only seen from afar, such as sand
  across a valley, travel is planned as before unless the trail happens to lead much closer.
- **Only a block seen going up marks a way blocked before setting off.** One that was there before the
  bot first saw the spot, or that it never saw, is found when a hop fails, as before.
- **Only names are kept for ordinary blocks,** not which way a stair faces or how grown one plant is.
  Things (chests, doors, beds) keep their full state.
- **Ridden travel is not on the trail:** boats, minecarts, elytra and portals. On foot, ladders and
  swimming are.
- **The same-spot rule is not used yet.** A block that turns up where the bot had recorded nothing is
  reported only if the bot had seen that cell empty, which covers anything built on ground it has seen.
- **Memory never fades.** A much-travelled world grows by the sizes above and nothing is thinned out yet.
- **The trail is saved as one file.** That is quick for a long time and grows with the trail. On the computer the
  timings above come from, it takes under 3 ms at 40 km walked and about 50 ms at 400 km; on an older, slower
  one, about 14 ms at 40 km and 160 ms at 400 km, so there the warning below comes at around
  60 km. A save that long would be felt once a minute. Nearly all of it is turning the trail into text;
  writing it is a small part. Things are saved as one file too, and stay small for much longer: about 3 MB,
  18 ms on that older one, with 4,000 chests and 4,000 doors remembered. A save of a part written whole (the
  trail, things, places, change notes) that takes over 20 ms is told in the log, `[world memory] Saving the
  trail took ...`, with how long building the text and writing it took and how big it was; so is a part that
  takes over 100 ms to open. Each is told once per world and dimension for as long as the bot runs, however
  often it goes back and forth. Either means the world has outgrown saving that part in one file.

## For Developers

All of it lives in `src/agent/memory/`:

| File | What it is |
|---|---|
| `cells.js` | Every block seen, one byte per cell in 16-block cubes, in region files with an index of which regions hold which names |
| `things.js` | Single objects with state, container contents, fields and herds |
| `trail.js` | Crumbs and links, and the quickest route between two crumbs |
| `places.js` | Sites found, named or told |
| `told.js` | Places a player told the bot of: reading the position, and seeing the spot |
| `changes.js` | Which differences are worth a note, and the notes |
| `news.js` | What memory has to tell the models in passing ([brain.md](brain.md#in-passing)) |
| `sight_kinds.js` | **The one list of what is worth a word when it comes into view,** a line for each kind |
| `sights.js` | What came into view, what lies together as one, each told once |
| `villages.js` | What makes a site a village |
| `cave_openings.js` | Ways into a cave, found in the open cells seen from outside |
| `look_round.js` | What memory adds to the answer of a look round: what stands about, and the ways into a cave |
| `boxes.js` | What lies together: cells in groups, and the boxes round them |
| `kinds.js` | **The one file that knows what a chest, a door or a crop is,** by name pattern |
| `block_state.js` | Block states to named properties and back, through the [edition seam](edition-seam.md) (`src/agent/edition/`), since each edition of the game numbers states its own way |
| `store.js` | Opens the five layers for one world and saves them together, timing each (`memory.timings`) |
| `recorder.js` | **The only part that touches the game.** Writes what the bot sees and does into the store |
| `noticing.js` | What a cell the recorder read means: a difference worth a note, whose work a block is, a new build spreading to the blocks touching it, fields and herds. Handed names and positions, never the game |
| `leads.js` | The places where something is remembered, what lies together as one: for `!recall` and for what a search adds |
| `home.js` | Where the bot lives, by the chest, the furnace and the bed it set up for itself, and which things are its own: plain code over the store |
| `navigator.js` | **The only part that drives the pathfinder.** Chooses where a trip ends and each hop along the trail |
| `commands.js` | What the model can ask, and how the answers read |
| `index.js` | **What code outside the folder may use:** installing it, and the pieces a host can put together its own way |
| `handle.js` | **What code outside the folder may ask at run time:** the questions on world memory's handle |
| `points.js` | The slot the handle is answered at (`WORLD_MEMORY`), for the other modules to ask, and the slots where memory asks them |
| `install.js` | Starts it for one agent, fair play on or off, and keeps the agent's saved places as places of its own |
| `from_above.js` | What the bot remembers round it seen from above: the map on the [MindServer page](mindserver-page.md#map) |
| `map_feed.js` | Memory as a chunk source for the map's feed: what Cartography is sent under fair play ([The Map](#the-map)) |
| `route_memory.js` | What a walk routed over the map asks of memory: places on the way, bridges, how it ended ([The Map](#the-map)) |

Which world and dimension the bot is in (`scope.js`), what a Java world is called (`java_world_name.js`), and the folder per world with its atomic writes and
damaged files set aside (`files.js`), are in `src/agent/scope/`, which chest sorting, farming, smelting and
explore use too.

**The store never touches the game.** The five layers are plain data handed names, positions and a clock,
which is why their tests need no server. Only the recorder reads the world, through perception. The
navigator's choices are kept apart from its walking in the same way: it is handed a small set of "legs",
and the real ones wrap the pathfinder.

**Staying apart from the game.** The store keeps names, positions and times, never the game's numbers for
blocks, states or items, which change with every game version. A world saved under one version loads
under the next; a block name the new version dropped simply never matches. When a game update does need
a tweak, `kinds.js` is where it goes. Its names are Java Edition's; it asks the
[edition seam](edition-seam.md) for a block's Java name (`java_names.js`), while memory keeps the names the game in
play uses. Which two blocks make one double chest is read from the state where the game keeps it there, and
otherwise asked of the [edition seam](edition-seam.md) (`otherHalfOf`), so a double chest is one thing
either way. What a sign says is asked of the seam too (`signSidesOf`): each edition keeps it in a block
entity of its own shape.

**How it hooks in.** Perception takes world memory as its memory (its `memory` option), and the
recorder does the looking around. Route planning asks perception in turn, so the pathfinder plans
over remembered blocks, and over the air the bot has looked through (`seenOpen` in `cells.js`): over ground it
looked down on, up to the height its eye was at, and under a roof it looked up at, down to its eye. Only as
far as the eye: in a tunnel the bot sees the floor and the roof from the height it stands at, and the rock
over and under the tunnel is no more open for that. Memory answers the agent's `SAVED_PLACES` slot
(`src/agent/points.js`) with the same calls as the agent's own place bank, and writes each name to that bank too, so
turning world memory off loses none. Travel has one line added: before it plans a walk, it asks a guide whether the
bot knows a way, and the navigator is that guide: memory answers travel's `TRAVEL_GUIDE` slot with it. See
[`core-hooks.md`](core-hooks.md).

**Standing by itself.** World memory imports its own files, what it is built on (perception, the edition seam,
`src/agent/scope/`) and the Mindcraft-CE files it plugs into (the settings, the command list, the skills,
Cartography's commands), and nothing else of this fork. What it does for the rest of the agent it answers at slots
of theirs: saved places (`SAVED_PLACES`), what a routed trip asks (`ROUTE_MEMORY`), the map's chunks (`MAP_SOURCE`),
the way it knows (`TRAVEL_GUIDE`), where it remembers what a search didn't find (`LAST_SEEN`) and what the bot perceives
(`PERCEPTION`). What it uses of this fork's other modules it
asks at **slots of its own** (`points.js`, [framework.md](framework.md)), which those modules answer. Each has a
fallback, which is what memory does when nobody answers:

| Slot | What memory asks | Who answers | With no answer |
|---|---|---|---|
| `WAY_PRICE` | What a spot costs a remembered way (a danger zone, a protected area, a place the legs gave up). A way that goes deeper into a dearer place, counting the walk onto it, is left to ordinary travel | Routing | Every spot costs nothing |
| `GIVEN_UP` | Whether the bot's legs turned back from a spot. A way that ends in one is left to ordinary travel | Routing | None |
| `BLOCK_OWNER` | Why a remembered block is someone's. A way blocked by one makes the rest of the trip dig nothing | Good-neighbor rules | No block is anyone's |
| `PLACEMENT_KIND` | Whether a block the bot just placed is to stay or to take down again, so a kept one is tagged `kept`, with the player who asked for it | Good-neighbor rules | Every block the bot places is `placed` |
| `FIELD_OWNERS` | Whose a remembered field is, for `!recall` | Farming, from its field book | `!recall` names no owners |
| `CHEST_OWNERS` | Whose a remembered chest is, for `!recall` | Chest sorting, from its chest book | `!recall` names no owners |

Four helpers that this fork's modules share it imports as they are: who is behind what the bot is doing
(`src/agent/turn/asker.js`), so only a player can tell it of a place, and a block built to keep is tagged with
whoever plainly asked for the action; how the trip in flight may go (`src/agent/library/trip_way.js`), which
shapes a hop past a blockage on the trail; whether the bot may take from a chest (`src/agent/library/chest_rule.js`),
which decides the chests a search's answer names; and which blocks are ground the world made
(`src/agent/library/natural_blocks.js`), as a cave lies under. A waypoint shared in chat it takes in the `answer` band of the
`message` pipeline (`src/agent/turn/points.js`), as it comes in: it never goes into history or to the model.

**Saying what it remembers.** A skill or a module that came up empty calls `youRemember(bot, what, options)`
(`src/agent/library/search_look.js`) and puts what it gives right after its own sentence. It answers a whole sentence with a space
before it, or an empty string when nothing is remembered or world memory is off:

```js
log(bot, `There is no crafting table within 16 blocks.${youRemember(bot, { block: 'crafting_table' }, { range: 16 })}`);
// There is no crafting table within 16 blocks. You remember one at 31, 95, 10: 120 blocks north, seen 2 hours ago.
```

| `what`, one of | What it asks for |
|---|---|
| `{ mob: 'sheep' }`, `{ mob: 'white sheep' }` | Animals, villagers and pets (`isHerdAnimal` in `kinds.js`), and sheep of one color; monsters are not remembered |
| `{ block: 'oak_log' }`, `{ block: ['chest', 'barrel'] }` | Blocks, by the names of the game in play |
| `{ thing: 'bed' }` | Every block of a kind in `kinds.js`: `bed`, `container`, `workstation`, `portal` and the rest. And `field`: crops of any kind, ripe or not |
| `{ item: 'iron_ingot' }`, `{ item: [...] }` | Items in the containers it looked into and may take from |
| `{ crop: 'wheat' }`, `{ crop: [...] }` | Crops, by their plants' names: how many were ripe, in the fields it may pick (`BLOCK_OWNER`), a field at a time |
| `{ place: 'base' }` | For a name the bot doesn't know: the nearest places it does know, named or not, and what is at each |

| `options` | What it does |
|---|---|
| `range` | How far the search looked. A block, a thing or a field nearer than that is left out: the search passed it over |
| `limit` | How many places at most: 3 when left out |
| `first(spot)` | The places to name before the rest, the bot's own beds say. A spot has a `name`, `x`, `y`, `z` and `distance` |
| `note(spot)` | A few words to say with a place: `"a villager's"` |

Code outside the folder imports only `index.js`, and `kinds.js` and
`block_state.js`, which only know about blocks and run nothing (the module's `shares`).
`tests/framework/module_imports.test.js` keeps that for every module, and `tests/memory/memory_imports.test.js`
keeps what memory itself may import.

At run time a module asks for memory's handle at its slot, `ask(agent, WORLD_MEMORY)` (`points.js`,
[framework.md](framework.md)), which has no answer with world memory off. A host or a test can read the same
handle as `agent.worldMemory`. The store
and the recorder behind it are kept under keys only memory's own files hold (`handle.js`), so their insides can
change without breaking anyone. While no world is open (before the first spawn), each question answers as if
nothing were remembered. The table is everything on the handle; `tests/memory/memory_commands.test.js` checks it
holds nothing else:

| Asked of the handle | Answer |
|---|---|
| `isOpen`, `dir` | Whether a world's memory is open, and the folder it is kept in (for a module's own file beside it) |
| `blockAt(x, y, z)` | The block remembered at a cell: a name, `'air'`, or null for never seen |
| `seenOpen(x, y, z, depth)` | Whether a cell is in air the bot looked through ([Finding the Way](#finding-the-way)) |
| `tagOf(x, y, z)` | Whose doing a cell's block is: `'placed'` (the bot, to take down again), `'kept'` (the bot, to stay), `'dug'` (the bot), `'built'` (someone else), or null |
| `ownerOf(x, y, z)` | The player a kept cell was built for, or null (the bot's own, or not kept) |
| `belongsToSomeone(x, y, z)` | Whether a cell's block is someone's: kept by the bot, or built by someone else |
| `nearestBlocks(names, from, {maxDistance, limit})` | The nearest remembered blocks of these names |
| `lookedAt(cx, cy, cz)`, `hasCells(cx, cy, cz)`, `eachCell(cx, cy, cz, visit)` | When a 16-block cube was last looked over, whether any of it is remembered, and each cell remembered in it |
| `contentsAt(x, y, z)` | What a container held when the bot last looked in |
| `thingsWithin(min, max, {kinds, names})`, `findItem(query, from)`, `fieldsNear(from)`, `herdsNear(from, {kind, maxDistance})` | Things in a box, containers holding an item, fields of crops, and animals and villagers |
| `placeNamed(name)` | A place the bot knows by name, with its bounds once it has seen it. "Home" or "base" with none saved is the one [worked out](#home) |
| `home()` | Where the bot lives, by what it set up for itself: `{x, y, z, has}`, with what of it stands there. Ask `homeOf` of `src/agent/home.js`, which goes by a saved place first and works with world memory off |
| `isOwn({x, y, z, also})` | Whether the bot set a thing up itself, and for itself |
| `ownThings(from, {kinds, limit})` | The things of some kinds (`kinds.js`) that are its own, nearest first: `{kinds: ['bed']}` |
| `placeAt(point)` | The place a point is in; never one the bot was only told of |
| `placesNear(point, options)` | Places the bot knows of, nearest first; one it was only told of has the kind `told` |
| `openingsNear(point, options)` | Ways into a cave it has seen, nearest first, each with whether it goes `down` |
| `takeInView({atMostMs, stop, afresh})` | Has memory take in all that is in view where the bot stands, at once rather than bit by bit, for a bot that stands and looks. Beside something that keeps changing, one look begun since is enough |
| `perception`, `navigator`, `scope` | Memory's perception, the navigator (null without the pathfinder), and the world and dimension |
| `rules` | The rules of sight memory records under |
| `save({budgetMs})` | Saves what changed, the cells within `budgetMs`; memory saves on a timer and when the bot leaves, so this is for a host that needs it sooner |

**Tests.** `tests/memory/*.test.js` cover each layer and the recorder on hand-built worlds.
`tests/live/memory_scenarios.js`, `tests/live/sights_scenarios.js` and `tests/live/navigator_scenarios.js` run the whole
thing on a real server with no model calls:

```bash
export MC_TEST_JAVA=/path/to/java
export MC_TEST_SERVER_JAR=/path/to/server.jar
node tests/live/memory_scenarios.js
node tests/live/sights_scenarios.js
node tests/live/navigator_scenarios.js
```
