# Fair Play

Fair play makes the bot play Minecraft the way a person does: **it may only know and do what a human
survival player in its place could.**

Stock Mindcraft doesn't work that way. The bot's library is sent every block in every loaded chunk and
every mob the server tracks, so the bot "sees" ore inside solid stone, chests in sealed rooms and zombies
behind walls. It can open a chest through a wall, switch itself into a cheat mode that uses `/tp` and
`/setblock`, and run model-written code with full access to the bot and to your computer.

With fair play on, none of that is possible. Everything below is enforced in code, so the model can't be
talked out of it.

## Turning It On

In `settings.js` (a profile can override it):

```js
"fair_play": "strict",   // "strict" | "custom" | "off"
```

| Value | Meaning |
|---|---|
| `"strict"` | Every rule on. This fork's default |
| `"off"` | Stock Mindcraft. Nothing is installed, and nothing behaves differently |
| `"custom"` | Start from strict, and loosen single rules with `fair_play_custom` (see "The Switches") |

If the setting is missing entirely, it counts as `"off"`.

**It checks itself when the bot spawns.** It picks a block buried in the ground under the bot and asks for
it the way every command and skill does. If the answer is anything but "unknown", fair play isn't really in
the way of what the bot is told, so the bot refuses every action and says why, instead of quietly seeing
through walls.

## What the Bot Can Know

| Sense | Rule |
|---|---|
| **Touch** | The cells its body is in, the ones just above and below, and the four beside it |
| **Sight** | A block is seen when a straight line from the bot's eye reaches one of its sides without crossing a full, opaque block. A mob is seen the same way, at any point along its middle or the edges of its body |
| **Memory** | With world memory on, blocks it saw before are remembered exactly as they were last seen. A furnace that someone removed while the bot was away is still "there" until the bot looks again |
| **Hearing** | Sounds the server actually sent: mobs, doors, trapdoors and gates, chests and barrels opening and closing, a mob's footsteps, and explosions, reported as "zombie (north-east, close)" or "door (opened) (east, near)"; a creeper's hiss and a bow's twang are told apart from a mob's other noises, as "creeper (hissing)" and "skeleton (shooting)". A direction and a rough distance, never coordinates. Other players' footsteps aren't heard: the server never sends them |
| **Name tags** | Players within 64 blocks are known even through walls, unless they are sneaking, when their tag is in view. Vanilla shows name tags the same way |

Details that matter:

- **You can see through** glass, leaves, water, ice, and anything that isn't a full cube: single slabs,
  stairs, fences, chests, doors, torches, and a piston that has pushed its head out. That is slightly
  generous (a slab does hide a little). A shulker box is a wall, as it looks.
- **Chunks the client hasn't been sent count as walls,** so the bot can't see into them.
- **The bot sees through a player's screen,** 70° tall on a 16:9 screen, about 102° across: Java's
  default field of view, used on Bedrock too (whose own default is 60). What is behind it, it doesn't see
  until it turns. `fov_degrees` sets the number, as the game's own FOV slider does; `360` sees all around,
  as `fair_play: "off"` does. A point is in view when it is on that screen, not in a cone: a cone as wide
  would show things above and below that a player can't see. Touch and hearing don't depend on the view,
  and light is ignored, as if brightness were turned up.
- **It turns its head as a player on a controller does,** a half turn in a second (`turn_speed`), a step
  each game tick: looking round, turning to a block it is about to dig, the fight and the reflexes alike. So a
  look behind takes time, and what it passes over on the way is what it sees. While its head comes round it
  walks the way it means to go on the keys (a step back, aside, a diagonal), as a player does, rather than
  the way it faces; and it looks down before it jumps to build a pillar under itself. A turn ends where the
  server sets its facing, as a teleport does, rather than swinging it back toward what it was turning to. To
  dig a block it turns only as far as the nearest part of the block it can see, a little in from the edge,
  as a player moves the crosshair just onto it, not to the block's middle: digging a staircase, that was
  most of a second each block.
- **While it walks, it looks a little down,** 25° below level, at the ground a few steps ahead, as a player
  does. Looking level, the ground closer than about 2.3 blocks is below the screen, and the bot would step
  onto ground it had never seen. Touch covers the cells around its feet either way. On a step up it looks
  level, as a player looks up a stair: tilted down, the cell its head goes into is above the screen. On a
  step down it looks 50° down, at the floor it steps onto: underground a cell never seen counts as rock, and
  a hole it steps into could be over a deep drop.
- **A mob that steps out of view stays known for 3 seconds,** so reflexes don't flicker when something
  walks behind a tree. It is known where it was last seen, standing still: the bot can't follow it
  behind the wall.
- **Memory is per world and dimension.** With [world memory](world-memory.md) on, which is the
  default, the bot remembers every block it has seen, what was in the chests it opened, places, the ways
  it has walked, and whether a place has changed. It records only what was in view.
- **With world memory off, the bot remembers nothing:** it knows only what it touches and sees now, and
  has no `!recall`.
- **Coordinates are fair.** Players have them on the debug screen.

This applies to everything that decides what the bot does: the state summary the model reads each turn,
every command's result, every skill choosing a target, every reflex, model-written code, and the route
the bot plans to get somewhere.

## What the Bot Can Do

| Rule | What happens |
|---|---|
| **Reach** | Clicking, digging, placing against or hitting something needs it within a survival player's reach of the bot's eye (on Java 4.5 blocks for a block and 3 for a mob, on Bedrock 5 and 3) **and in view right now**. To place a block, the side being clicked must be in view. Under a narrowed field of view the bot turns to face a block within reach before clicking, digging or placing against it, as a player does; one behind a wall is still refused. It doesn't turn to hit a mob: what swings at one looks at it first |
| **No slash commands** | A chat message starting with `/` is dropped before it reaches the server, except whispers (`/tell`, `/msg`, `/w`) |
| **No cheat mode** | Mindcraft's `cheat` mode stays off whoever asks: the model, a player typing `!setMode("cheat", true)`, a profile, or generated code |
| **Never an operator** | If the server makes the bot an operator, or puts it outside survival, it stops acting and says why until that is undone |
| **Model-written code** | Runs in a compartment that is handed a stand-in for the bot: reads are copies, searches answer from what the bot perceives, actions go through the same reach rule, and the protocol client, raw world and events simply aren't there. `allow_insecure_coding` is still off by default |

A refusal is a message the model can act on, for example:

> You can't see the block at 3, 1, 0 from here, so you can't open it. Move to where you can see it.

## How the Bot Plans a Route

The pathfinder turns "go there" into steps. Stock, it plans over every loaded block, so its choice of
route used caves the bot had never entered, knew how thick a hill was before digging into it, and stepped
round lava that was still behind rock. With fair play on, it plans over what the bot knows:

| A cell that is | Counts as |
|---|---|
| In view right now (within 24 blocks), or touched | The block that is there |
| Seen before | The block as it was last seen. This is [world memory](world-memory.md): without it only what is in view is known |
| Seen to be empty, now or earlier | Air |
| Never seen | **Open ground:** the bot may walk through it and may stand on it |
| Never seen, while the bot is underground | **Rock,** like the ground the bot stands on, which a route digs through (standing on something built, a dungeon's cobblestone floor, like the nearest natural ground it has seen within eight blocks). Down in a cave the open space is the cave the bot can see, and the rest is rock; taken for open ground, the rock it hadn't seen made tunnels that weren't there, and a bot climbing out of a cave planned through them, dug in, and planned again, for minutes. Underground is where it is dark over the bot's head and it sees no daylight anywhere near, as a player sees it go dark in a cave: no sky light where its head is, and none in any of the open cells it has seen within twelve blocks. Java's server sends that light; a Bedrock server sends none, so there it is worked out from the blocks, as the game does on the player's device: straight down from the sky, then spread sideways, so a cell under a ledge is lit as on Java. Judged on Bedrock by the roofs the bot had seen instead, a bot on the floor of a tall cavern, its roof out of sight, took itself for standing in daylight, and tunnelled sideways through rock it took for open ground. A dark hollow under an overhang, a few blocks from open air, is not underground: a player in it sees the daylight outside, and judged by the bot's own cell alone, every unseen cell turned to rock with each step into such a hollow and back to open ground with each step out, and the bot went in and out of it for whole trips. A guess for planning only, like the rows below |
| Never seen, past the edge of sight, straight on from open space the bot sees | **Open ground,** underground too, up to about as far again as the bot can see: a tunnel or cave seen to run on to where sight gives out goes on past it, as a player takes a tunnel fading into the dark to go on. Taken for rock there, the far end of a long tunnel was solid to the route, which went back the way the bot came and dug through the wall beside it. Only past the edge of sight: a cell nearer that the bot doesn't see is hidden behind something. The edge is where it was when the bot last took stock of what it knows, a moment ago, not where the steps it has walked since would put it. And only from open space within sight, of that spot or of where the bot stands now: open space the bot remembers from farther off than it sees starts no such run, so what it took to lie behind that stays as it was. The rock round the tunnel and under it stays rock |
| Never seen, under water or lake ice the bot has seen | **Water.** A frozen lake goes on under its ice: taken for open ground there, or beside the bank for the bank's rock, the cells under the ice were a floor to the route, and bots walked in under the ice and drowned. A lake's surface hides its depth, and a person takes it for deep water, not for a floor just under the surface. So a way across swims at the surface, or goes round when that is quicker |
| Never seen, level with lake ice the bot sees beside it, over water | **That ice.** A frozen pond's ice is a sheet, and a swimmer under it sees the sheet round them and not the piece right over their head. Taken for open, that piece was a hole to swim up through: the bot rose into the ice and lost seconds of air before it planned again and broke it. Only the cells right beside ice in view, and only over water (seen, or never seen either): the bank beside a pond is not ice |
| Never seen, walled in by natural ground the bot has seen, with no air seen beside it | **That ground.** Nothing could be seen past it: it is the rock behind a face the bot saw. Taken for open ground, a staircase dug up out of a cave went into rock the bot had no way to see until it had dug to it, and the bot pushed against it again and again. Air the bot looked across is seen, so a cell with open space beside it is not walled in. Like the row below, a guess for planning only |
| Never seen, behind a face of natural ground the bot sees | **That ground,** up to eight blocks behind the face: natural ground stands between the cell and the bot's eye, as a person takes a cliff to be solid behind it. Taken for open ground, the inside of a mountain was a cave to the route, and bots at its foot dug into the face for whole trips. Past eight blocks, and above the line of sight, it is open ground again. Only behind a face: rock that is rock just because the bot is underground (the last rows) starts no such run, so it is open ground again when the bot comes up. A guess for planning only, like the rows below |
| Never seen, beside open space the bot has seen that has no daylight and a roof of natural ground | **Rock,** like that roof, wherever the bot stands. A cave seen from outside ends where the bot's sight of it ends, as it does once the bot is inside (the row on being underground). Taken for open ground from outside, the unseen inside of a cave under a mountain was the short way through it; two steps in, the bot was underground, the same cells were rock, and no way on was left. A player takes a dark hole for a hole, not for a pass. The roof is one seen over that open cell or over an open cell next to it, since a look across a cave takes in its ceiling here and there. Under leaves, glass, ice or anything built nothing is taken: past the seen part of a wood or a house is more of it. A guess for planning only |
| Never seen, under natural ground the bot has seen | **That ground.** A person knows there is more earth under the earth they walk on; taken for open ground, it made a tunnel as cheap as a walk. Natural ground is stone, dirt, sand and the like (the sulfur and cinnabar of the sulfur caves too), and the packed and blue ice of an iceberg: not leaves, wood, lake ice, snow or anything built, which stand over open space or water. It is a guess for planning ahead only: a step next to the bot, a jump and a drop need ground it has looked at, as the top of an overhang hides the drop under it |

Open ground is the optimism a person walks with on the surface: "I have not been over that ridge, so I will
assume I can walk there, and look when I get to it."

- **But it doesn't drop onto ground it hasn't seen.** A step down to the side is planned only when the ground
  it lands on has been seen. The cells just under an edge are hidden by the ground the bot stands on, so a
  person looks over before they step off; taken for open ground, they had the bot step off ledges and
  cliffs. Level ground and climbing up stay optimistic. Digging out the block under its own feet is planned
  only onto ground it has seen (back down a pillar it built, say): what is under that block is out of sight
  until it is gone, and a player doesn't dig straight down. Coming back down to a deep cave, bots dug straight
  down from the ground over it, into its roof, and fell forty blocks to their death. It digs its way down by
  steps instead, as a player does: underground, or heading for a goal deep in the ground (under height 40 and
  24 or more below it), a step down a block to the side that digs out the cell it goes into may land on ground
  not yet seen. Once that block is gone the floor under it is in view, and the walk looks at the step again the
  moment the dig ends, before the bot steps down: a step that opened onto a cave, or onto lava, is planned
  again. Only down as far as the goal: a player digs down to get lower, and coming up out of a cave, bots whose
  routes dug down through unseen rock below the goal spent their trips there instead of going back the way they
  came in. Not on the surface otherwise, where the ground under a hillside is only guessed at: with each cell of
  it a way down, routes at the foot of a mountain dug and wandered for minutes. A step
  straight down with nothing to dig, next to the bot, is a drop too, however deep: down a column of cells
  never seen beside the rim of a drop, each taken for ground to stand on and then stepped through, a bot fell
  28 blocks. Far ahead it stays, as the way a route goes downhill over land not yet seen.
- **Up through the ground it digs by steps too, never straight up.** What is over the block above the bot's
  head is out of sight until that block is gone, and sand or gravel there falls on the bot, as lava or water
  pours in. A player digs a staircase up, as down, so what falls lands on the step ahead, and is dug again
  there until it stops falling. Building a pillar up an open shaft digs nothing, and stays. So does breaking
  the ice over water the bot is swimming in: a swimmer has no stair to dig.
- **Nor onto a spike.** Pointed dripstone and the sulfur spikes of sulfur caves are never ground a step lands on:
  a spike's top is a point, and one hanging from a roof can be stood on only once the block it hangs from is dug,
  when it falls, with the bot on it. Digging down through a cave's roof onto a spike it had seen from the cave
  below, a bot fell fifteen blocks and the spike killed it. A remembered spike doesn't say which way it pointed,
  so the rule goes by name. The look at a step just dug holds to the same: a spike the dig uncovered under the
  step hangs from the block that was dug, so the route is planned again before the bot steps in.
- **And it looks where it puts its feet.** Open ground is trusted only while it is still a few steps ahead:
  a step within three blocks of the bot must land on ground it has seen. Through a player's screen the
  ground beside and behind the bot is out of view, and a route that turned that way had the bot walk off
  the rim of a shaft at its own level, onto air it had never looked at. A step that digs its way or places
  its own ground, and swimming, are left alone. So is a step whose ground is still over the bot's eyes: up a
  ladder, under the lip of the ledge it leads to, the top of that ground is hidden by its own edge, and the
  bot sees it as it comes up over it. A step off a rim refused this way has the bot look over it, and
  when the foot of the drop stays out of sight past the rim, that stretch of rim is a drop with an unseen foot
  for a minute: no step into it under the rim, down off the rim or along under it, lands on ground the bot
  hasn't seen, near or far, and the route goes down some other way. A way down a few steps ahead onto ground
  not looked at is looked at before the bot gets there, once from where it stands, and held the same way when
  its foot stays out of sight: building out over a drop, each placed block plans again, and each route went down
  a few blocks past its end, never near enough to be refused, so the bot built on into the open air. A jump across a gap (the pathfinder jumps up to four
  blocks) lands only on ground the bot has seen, however far ahead it is, and is made only over a gap with a
  floor seen not far below it (the pathfinder's own drop height): a jump can fall short. It never jumps up a
  block across a gap, which the bot misses often, and every jump costs a couple of blocks' walk more than the
  pathfinder's price (one block, whatever the jump's length), so a jump is made only where it saves a way round. Before it sets off on
  a walk it looks down at the ground of its first steps, if it hasn't seen it: a bot standing with its eyes on
  the horizon can't see the ground at its feet, and could otherwise take no first step at all. The same for
  the ground of the two steps after, straight toward the goal, once from where it stands: a short way across
  that turns off beside the bot is ground it walked past without looking at. At the edge of
  a ledge it looks down the drops beside it too, as far as a drop goes, at the first cell of each it hasn't
  seen, the ways toward the goal first: the air beside its feet can be seen while the ground a few blocks
  under it never was. It looks down each one once from where it stands, since the lip of the ledge can keep a
  landing out of view. And when the first few cells toward the goal, at the body's height, are only taken for
  ground (behind a face it saw from somewhere else), it looks level that way, once from where it stands: at the
  corner of a corridor, the next passage was otherwise earth to the route, which dug through the wall instead.
  With its head under water and no open surface in view near it, it first looks round, once from where it is:
  under the ice of a pond, the water behind it was open air to the route, which swam back there and planned
  again as each patch of ice came into view, until the bot was out of breath. Every walk sent to the
  pathfinder begins with these looks, a walk to a drop to pick up as much as a walk to a place, and exploring
  looks the same way before each leg. A trip that looked before it planned its route walks on that look: it
  isn't made again as the walk begins.
- **It jumps from high up only into a pool it can see is deep.** The pathfinder lets a route drop any
  height into water. Fair legs keep a drop longer than the pathfinder's usual four blocks only when it
  lands in still water (a source, not a stream running or falling down a wall) with more water seen under
  it: a trickle on the floor of a shaft, or a waterfall down its side, doesn't break a fall of fifty blocks.
  Down a column of vines it knows of (seen, or climbed through), the fall counts from the lowest vine over
  where it lands, since a vine slows a fall: a bot that climbed a vine-hung trunk climbs back down it. Vines
  it never saw are open ground to the search, and take no fall. Nor does it swim into a waterfall with no ground seen close under it: falling water carries a swimmer
  down with it. And it never swims up a waterfall: down a mountain's stepped face the water runs across a
  ledge every few blocks, so there was always ground close under the next step up, and bots swam up the
  falls to a ledge twenty blocks up with no way on, or lost the stream forty blocks up and fell to their
  death. A player goes up beside a waterfall, not in it. A waterfall the bot has seen stays one when it is out
  of sight: world memory keeps water by its name alone, which reads as still, so fair legs keep which water
  they saw falling, and a route doesn't go up remembered falls that it would refuse in view.

- **A trip into country the bot has not seen is planned straight at the goal,** at once, even to beyond
  the chunks the server has sent.
- **It looks as it goes.** A few times a second the next steps of the route are checked against what is
  now in view. When a step turns out to be a drop or a rock face, the route is planned again from where
  the bot stands. So is the step the bot is taking: one whose landing turns out to be air, or whose cell
  turns out to be rock, is planned again before the bot gets there. It waits for the bot to land or to
  finish a block it is digging first; a bot hanging on a ladder or a vine is planned for where it hangs.
  The cell over the top of a ladder or a vine counts as a landing: the climb holds the bot up there.
- **It looks up a climb.** A ladder or a vine leads straight up, and the walk looks level, so the cells the
  climb comes out through stay out of a narrow view the whole way up; never seen, they are open ground,
  and a route climbs the vines on a tree trunk into the leaves they hang from. A player looks up a ladder
  before they climb it. When a climb is a few steps ahead, or under way, the bot looks up at the cells its
  body will pass through on each step straight up (the cell it comes to and the two over it) and at the
  first two steps that lead off the top, once for each cell it hasn't seen from where it stands, and from
  each cell of the climb as it goes up. What the look shows is taken in at once, since the walk turns the
  bot's eyes level again a moment later. Seen, the top of the climb is planned on as it is: leaves in the
  way are dug, or the route goes another way.
  A route that ends short of the goal, because its last steps were on ground the bot had not seen and
  turned out not to be there, is planned again too, instead of leaving the bot standing at its end.
- **What it has seen, it plans round from the first step.** A wall it met yesterday is walked round today,
  not walked up to.
- **Natural ground is believed to go on behind the face the bot sees,** up to eight blocks behind it, as a
  person takes a cliff to be solid: a cell never seen with natural ground between it and the bot's eye is
  more of that ground. Taken for open ground, the inside of a mountain was a cave to the route, and bots at
  a mountain's foot dug into its face again and again. Past eight blocks, and above the line of sight, land
  never seen is open ground again. Digging in can still look cheaper than it turns out to be, and lava
  behind a rock face is no reason not to dig until the bot has seen it. A cell once taken for ground this
  way stays ground until the bot sees it, wherever it stands then: which cells the guess reaches depends on
  where the eye is, and worked out afresh at each step, a cell on a route was rock one step and open ground
  the next, so the route was planned again at every step and the search for a way up never finished.
- **A search for a route has 30 seconds, not the pathfinder's 5,** while the bot walks the best part of the
  route found so far. Underground, a search toward a goal far off seldom finishes, and running out of time
  ended the walk. When the bot has walked to the end of that part while the search goes on, the search is
  left to carry on: started over each time, in a hollow where the best part so far was a step or none, it
  never finished.
- **The bot works out the way before the first step of it.** The pathfinder walks the best part of a route
  it has so far while its search goes on. That part leads to wherever the search has got nearest the goal,
  whatever it costs, and the finished route starts where the search did: a bot that has meanwhile walked
  down a slope it can't climb again is no longer on it. So the bot stands while a search has thought for
  less than two and a half seconds, which is longer than a search over open country takes. A search that
  runs on past that is one with no easy answer, and the bot walks the best part so far while it goes on.
  The time is counted over every search since the last one that ended: deep in a cave a search for a far
  goal seldom ends and is started over every second or two, and the bot doesn't stand for each. And it
  stands only where it can, on the ground: on a ladder or a vine a bot that presses nothing slides down,
  and in water it sinks, so there it walks the best part so far while the search goes on. Nor does it stand
  when it is getting away from something: then the best part so far leads away, which is all the walk is for.
- **A long walk goes along a corridor.** For a goal more than 96 blocks off, a rough map of what the bot has
  seen, walked and tried picks the way, and the bot walks it a short leg at a time, going round what failed:
  [corridors.md](corridors.md). With `corridors` off it goes a stretch at a time instead, as the next point says.
- **Without corridors, a long walk goes a stretch at a time.** For a goal more than 96 blocks off, the bot first walks stretches
  of 64 blocks, each ending anywhere 64 blocks nearer the goal, at whatever height that turns out to be, and
  plans to the goal itself once it is near. A stretch that had to end at one point on the straight line
  sent bots round and round under a mountain's face for whole trips when that point was on the face. A search for a goal hundreds of blocks off, over a
  mountain the bot had seen the foot of, didn't finish in time, and the best part-route found so far ended
  in a hollow under the mountain's face, where bots spent whole trips. A player crossing country heads for
  a point on the way and picks the next as they see the land. Two stretches in a row that get it no nearer,
  and it plans to the goal as before. Not underground: there a straight line is a tunnel through rock, and a
  player in a cave follows the cave. Nor toward a goal deep in the ground (under y 40, and more than 24
  blocks below the bot): a player going back down to a deep cave heads for the way in they know, not for the
  ground over it. Stretches took bots away from the shaft they had climbed out by, to the spot over the cave,
  where they dug straight down into its roof and fell to their death. Between stretches, the bot looks again
  for a way it remembers (with world memory on): crossing country after its trail broke, it may come within
  reach of the part that leads home.
- **A walk across country that finds itself underground goes back out.** The inside of a cave the bot hasn't
  seen is open ground for all it knows, so a stretch can lead into the mouth of a cave that lies toward the
  goal. In there the bot is underground, the walk is planned to the goal itself, and a search for a goal
  hundreds of blocks off ends at the cave wall nearest it: the bot stood there for the rest of the trip. A
  player on the way to a place across the hills who walks into a cave turns round. The bot keeps a trail of
  the spots where it stood in the open on a long walk. When it is underground between two legs or stretches of
  one, or for three seconds in the middle of one (which is stopped), it walks back to a spot on that trail sixteen blocks
  out and ten clear of the way in, takes where it turned and the way in for a dead end for a while, and
  goes on from there. While it goes round them, world memory follows no remembered way into them
  either: the trail the bot laid going in is the way it just gave up. It goes back twice from one way in. After that, or with no such spot within 48 blocks (a walk that began in a cave
  has none), the walk is planned from where it is, as before.
- **A pocket it goes round in for a minute, no nearer the goal, is a dead end for a while.** The search ends
  in the cell it got nearest a far goal, and that can be a pocket that leads nowhere, like a hollow under a
  mountain's face. When a minute goes by without the bot getting four blocks nearer than it was, the spot
  where it got nearest costs more to step in for three minutes, and the route is planned again: it goes round.
  A walk that reaches its goal starts the minute over: short walks about one place, each to its goal, are work
  there.
- **When the route is planned again for something it has just seen, it keeps to the way it was going.** Steps on
  the route given up cost a quarter less, so the new route goes round what changed and carries on, unless
  another way is clearly better. Over ground not yet seen every route is a guess, and without this the bot
  turned from one guessed way to another and back, at a mountain's foot for minutes.
- **Only mobs the bot knows of** make a route cost more.
- **A climb up vines costs more,** about six blocks of walking a block up. Vines hang off tree trunks and
  cliffs into leaves and overhangs, and the top of them is seldom a way on: a route went up the vines of a
  dark oak's trunk, found nothing at the top, and the bot slid back down, over and over. A player climbs a
  ladder to get somewhere, not the vines on a tree. Where vines are the only way up, a route still takes them.
- **A step onto farmland costs more,** about three blocks of walking, and a drop or a running jump onto it
  about thirty more: a player walks round a field, and a landing from any height tramples farmland back to
  dirt and uproots what grows on it. Where a field is the only way, a route still crosses it on foot.
- **A drop of two blocks or more costs more,** about eight blocks of walking: it is a way the bot can't
  climb back up. A one-block step down near by is taken instead, so the way back is the way it came. With
  no other way down, it drops.
- **Swimming under a roof costs more,** about eight blocks of walking a step: under ice, with water over its
  head and no air to come up for, a player swims a block or two, not across a frozen lake.
- **A dig made from water costs what it takes there.** The pathfinder prices a dig by how long it takes on dry
  ground. With the eye under water it takes five times as long, and floating, with nothing to stand on,
  twenty-five times. A tunnel dug out of that water fills with it as it is dug, level and down, as far as water
  runs (seven blocks), so its next blocks are priced as dug under water too. From the floor of a frozen pond
  the way out is up through the ice, not through the pond's wall.
- **A swimmer builds no step.** With water over its head the bot has no footing to jump from: it rises
  through the water, and a block set down beside it there is no stair. The pathfinder offers that jump at the
  price of a stroke upward, so a route under water gets no step up onto a block it would place. A bot wading,
  with its head in the air, stands on the bottom and builds a step as on land.
- **A block set down costs the time it takes,** about five blocks of walking on top of the pathfinder's one.
  The pathfinder prices a block it places like a block's walk, and placing one takes a second or two: the bot
  stops, backs to the edge or jumps, turns and places. So a route builds only where building saves a real way
  round, and a bot keeps its blocks for the gap or the ledge that needs them.
- **A step beside lava costs more,** about ten blocks of walking: lava the bot has seen in the cells round a
  step, level with its feet or with the ground under them. The pathfinder keeps out of lava but walks right
  along its edge, and a bot is carried on as a player is: it slides on ice, it is knocked aside, it lets go
  of the keys when a route is planned again. On Bedrock, bots crossing the ice by a lava flow were carried a
  block over into it. A player keeps a block away from lava where they can.
- **A route digs beside water, but not beside lava.** The pathfinder won't dig a block beside any liquid,
  so that nothing runs onto the bot. Running water does a player no harm: they swim, and dig on. A bot
  building up out of a cave dug into a pocket of water in the rock, every block round it beside the water,
  and had no step it could take. While a route is planned, only lava the bot knows of beside a block keeps
  it from being dug, and water in view over a block with no air over the water: ice, or more water than a
  player swims up through on one breath. The water would come down onto the bot, with no way out but up
  through it, dug while swimming: a bot that dug into a frozen lake from below drowned under the ice. Only
  water the bot sees right now draws that line at a block. Water it remembers, or takes to be under ice it
  walked over, tells it a lake is up there, as a player under a lake they crossed knows it is overhead, but
  not which block is its bed: a step that digs a block with such water up to four blocks over it costs
  more, so routes keep under dry ground where they can, and dig on where there is no other way. A lake it
  has never seen is not known at all, and it can dig into one, as a player can.
  Out of the water, a step that digs a block within two blocks of water the bot knows of, to the side at
  about the same height, or right over it, costs more too: the water may come out into the hole, onto the
  bot. A bot that had climbed out of a frozen pond dug back down the pond's wall and let the pond out. It is
  a band with one price, not a line at the last block before the water, so what the bot remembers counts as
  much as what it sees. A route goes down somewhere dry where it can. A bot already in the water lets in no
  more than it swims in, and pays nothing extra.
  These prices are weighed against digging somewhere else, so they grow with the price a walk puts on a dig:
  a walk that would rather not dig counts every dig ten times over, and digging near water ten times over too.
  Collecting blocks keeps the pathfinder's rule as it is.
- **Water that breaks in is plugged.** A lake the bot never saw is open ground to it, and a route can dig
  into one. When water runs into a cell the bot dug a moment ago on its walk (a block gone within its reach
  while it is walking somewhere; not judged by the route in hand, which the pathfinder drops for every block
  dug while its search is still running, as on a long climb), the route is planned again at once, and
  the new route starts with a step that puts a block into that cell (against a solid block it has seen,
  within reach) before it goes anywhere; once the plug is in, it is planned once more. For a minute after,
  the cell is not dug again, nor is any block within three blocks of it at that height (a block up or
  down); lower down a dig costs a little more: the bot saw the lake come in there, so it knows the lake is
  right there, as a player who just plugged such a hole would. That is a rule, where other water near a dig
  is a price, because a price doesn't hold a bot underground: a search for a far goal seldom ends there, and
  the bot walks the part of a route found so far, which leads to wherever the search has got nearest the
  goal, whatever it costs. With no block to place, or nothing to put one against, the new route goes without the
  plug. Water from the hole runs on, down into what the bot dug a moment before and into what it digs beside
  the water after: that is the same water, and nothing is done about it (a cell dug with running water known
  beside it, or within three blocks of a hole just opened, level with the hole or lower). Once the bot has plugged the
  hole, only water lower than it is still that hole's: water that comes in level with the plug is another
  hole in the lake's bed, and is plugged too. A lake's own still
  water beside the cell is no such thing: dug into from the side, the lake is let in, and plugged. A bot that
  dug up into a frozen lake dug on along its own flooding tunnel, under the water, and drowned. Ice the bot
  breaks over water turns to water (on Bedrock Edition by way of air), and that is not water breaking in:
  plugging it, a bot under a pond's ice shut its own way out.
- **Dark ground costs more,** on every step: where no lamp lights the ground and the sky's light is too dim,
  hostile mobs spawn, and a player can see where it is dark. A lit way up to about twice as long is taken
  instead. It is a price, not a wall: with no lit way, or at night when it is dark everywhere, the bot still
  goes, and one already in the dark can always walk on. On Java the light is the one the server sends, except
  that the sky's light counts as full over ground with no roof the bot has seen over it: what the server sends
  can come through with no daylight at all for a mountain's open slopes at noon, and steps up the slope turned
  dear one by one as they came into view, and the bot turned back. A Bedrock server sends none: the sky's
  light is worked out from the blocks, as the game does on the player's device (straight down, then spread
  sideways), and a lamp's from the lamps the bot has seen near it. Ground never seen near the bot (within eight blocks) is judged from
  what the bot did see, a roof over it and lamps near it, as a player knows it is night over the ground out of
  view too: priced as nothing, it was the cheap way at night, and a bot fleeing a
  zombie built a pillar into the unseen air over its head instead of walking away. Farther off it isn't priced:
  its light is anyone's guess until it comes into view, and pricing it all the way made a far search at night go
  through a thousand times the cells. It matters on any difficulty but peaceful.
- **A step it can't make, it stops trying for a while.** The pathfinder gives a step a few seconds and plans
  again, and the same step comes first again: a running jump its walking works out it would miss (it then lets
  go of the keys and waits), or a block the server won't let it place. A step the walk gave up on three times
  from the same spot, or whose block wouldn't place or dig three times, is left out of routes for two minutes,
  so the next plan goes another way. One miss can be bad luck, so a step gets three tries.
- **Powder snow is dug through, and costs more.** It looks like snow and holds nobody up: a player who
  walks onto it sinks in, wades slowly and starts to freeze. The pathfinder and the bot's physics take it for
  air. A step whose feet or head would be in powder snow the bot has seen digs it out of the way (a moment
  by hand), and each block of it costs about three blocks of walking on top, so a way round on ground that
  holds is taken when there is one. A bot that has sunk in digs its own way out; a walk that may not dig
  wades, and pays the price all the same.
- **Deep snow is dug off a step.** Snow lies in layers, and a body stands on top of them. The pathfinder
  takes a cell with any snow in it for level ground. A step that ends on snow the bot sees lying more than a
  step's rise above where it stands (or more than a jump's, up a block) digs the snow first, for about two
  blocks of walking on top; a walk that may not dig has no such step. A step across a corner clears only the
  cell it ends in, so there is none between two cells of snow that deep, which a body can't pass between.
  Only snow in view is measured: memory keeps that there was snow, not how deep it lay.
- **A drop into a hole costs a bot with empty hands much more.** A bot that holds no tool that digs rock and no
  blocks to build with can't get back up a drop of two blocks or more: it can't jump it, cut steps or build
  a pillar. Such a drop costs about forty blocks of walking on top when it ends in a hole: under a roof the
  bot has seen, at the bottom of a pit (walls it has seen at head height on three sides or more, within four
  blocks), or anywhere while the bot is underground. So a route goes down into a hole only when there is no
  other way within reach, whether it steps off an edge or digs down through the floor it stands on. In the
  open a drop costs what it always did, and so it does with a pickaxe, or with blocks in the bag: four at
  the least, and as many as the drop is deep. A block or two picked up on the way is not a way out.
- **A step that would hurt costs more.** The pathfinder takes a ripe sweet berry bush and a wither rose for
  air, and magma and a lit campfire for ground like any other, and walked the bot through a berry patch and
  across a magma floor beside open ground. A step into one the bot has seen, or onto one, costs about ten
  blocks of walking on top, so a way round is taken when there is one. A bush or a rose in the way, which
  breaks at a touch, is broken where the walk may dig, for about three. A slantwise step past the corner of one
  costs the same, as a player cutting that corner is pricked by the bush or burnt by the magma under it. The edition seam says which blocks
  hurt (`hurtsAt`). Fire, lava and cobweb the pathfinder already keeps out of; cactus is solid, and no route
  walks into it.
- **A block is placed only against something solid.** The game puts a placed block on the face clicked,
  unless the block clicked is one a placed block replaces, such as a thin layer of snow or grass: then it
  goes into that block's own cell. Nothing can be placed against air or water. The pathfinder checks
  neither, and planned pillars against the snow under the bot, or, planning from mid-jump, against the air
  under it. A step that places now needs a solid block to place against: from where the bot stands, one
  that is there; further along a route, an empty cell is let be, as an earlier step of it places that block.
- **No digging under a block that would fall in.** The pathfinder won't dig under sand or gravel. The edition
  seam (`fallsUnheld`) adds red sand, concrete powder, anvils and the dragon egg, and on Bedrock a layer of
  snow, which falls there as sand does: a bot dug under snow, the snow dropped into the hole, and it dug
  again for minutes.
- **Places where the bot met danger cost more to go into,** with the threat reflexes on: where it saw
  illagers, an archer aim at it, or heard an explosion ([danger zones](threat-reflexes.md#danger-zones)).

Skills, commands, mining, combat and the trail all plan through the same pathfinder, so this covers them
all. The walking itself, the step-by-step physics, still feels the real ground under the bot, as a
player's legs do.

## What Changes for the Model

- `!nearbyBlocks` and `!entities` (and the state summary built from them) list only what the bot perceives.
- `!entities` adds lines such as `heard: zombie (east, close)` for sounds whose source isn't in view. A
  creeper's hiss and an explosion are listed even in plain view. Through a player's screen the line also
  says which side of the bot it came from: `heard: zombie (behind you, south, close)`.
- A creeper's hiss or an explosion close by also reaches the [creeper reflex](threat-reflexes.md) the
  moment it is heard, with the same direction and distance band and nothing more.
- Through a player's screen, `!entities` says that only what is in front is listed, and `!lookAround`
  turns the bot round to look every way, three or four looks, each held a moment so world memory sees it.
- A skill that searches (`!collectBlocks`, `!searchForBlock`, `!searchForEntity`, `!attack`) looks round
  first when it found nothing, or only something more than a step or two away, unless the bot has looked
  every way from about there in the last fifteen seconds. What the bot saw before, memory already answers.
- A long walk along a [corridor](corridors.md) looks round before it picks its way, and again where a leg of
  it failed, so the land far off is known on every side, not only the side the bot happened to face.
- Gathering picks up only the drops the bot can see. When a block it broke gave nothing, the bot looks at
  the floor where the block was, and if no item is to be seen there, steps over to the hole when it is at
  or below its feet, and looks again. A drop at the bottom of a hole beside the feet can hide behind the
  block the bot stands on, or below the screen, and it was left on the ground. The drop of a block broken
  above the feet, such as the top log of a tree, falls and spreads as it does: the bot looks for it on the
  ground under where the block was, a few blocks round. The bot never knows where the drop is, only where
  the block was.
- With world memory on, `!recall("sand")` lists the nearest sand the bot remembers seeing: where, how far,
  which way, how long ago. Searches like `!searchForBlock` use the same memory.
- "Could not find any sand" now means "haven't seen any". An empty-handed search says so, so the model
  explores instead of giving up.
- A skill given a spot by its coordinates (`!placeHere`, the `placeBlockAt` tool, `breakBlockAt` and
  `tillAndSow` in generated code) looks at the block there before deciding anything from it. When the bot
  doesn't know the block, it walks within three blocks and looks; one still hidden is reported as "can't
  see the block at …", never by name. `placeBlock` places against a side the bot can see.
- `!digDown` digs a staircase, one block forward for each block down, the way the bot faces. Each block it
  will stand on is in view before it steps onto it. It stops at lava or water it uncovers, a drop of more
  than two blocks, or a block it can't dig, and says which.
- `!goToSurface` climbs to the highest ground the bot knows of above it, looks again from there, and stops
  under open sky. It no longer names the height of a surface it hasn't seen.

## The Server's Part

The bot checks itself, but a server can remove whole classes of cheating before they start:

- **Survival mode, and never make the bot an operator.** Then no code can spawn items or teleport.
- **Anti-xray, if you run Paper** (`anti-xray.enabled: true`, `engine-mode: 1`, and raise
  `max-block-height` to cover the whole world). Buried ores are then never sent to any client. Use mode 1,
  not mode 2: mode 2 sends fake ores, which the bot would chase.

Anti-xray hides only fully buried ore. Chests in hidden rooms, mobs behind walls and ore in sealed caves
are still sent, which is why the bot-side rules exist. The live tests run with anti-xray **off**, so they
pass on the bot's rules alone.

## The Switches

With `"fair_play": "custom"`, list only the rules you want to change. Each one is checked in exactly one
place in the code, so flipping one changes that rule and nothing else.

```js
"fair_play": "custom",
"fair_play_custom": { "ores_through_walls": true },
```

| Switch | Strict value | Other values |
|---|---|---|
| `sight` | `"rays"` | `"open_face"` (a block counts as seen if any side touches a see-through cell), `"all"` (no limit) |
| `ores_through_walls` | `false` | `true` |
| `containers_through_walls` | `false` | `true` (chests, barrels, furnaces, hoppers) |
| `stations_through_walls` | `false` | `true` (crafting tables, beds, doors, anvils) |
| `mobs_through_walls` | `false` | `true` |
| `players_through_walls` | `"nametag"` | `true`, `false` |
| `fov_degrees` | `70` (Java's default: a 16:9 screen 70° tall, about 102° across) | the game's field of view, the screen's height in degrees: `30` to `110`; or `360` to see all around |
| `turn_speed` | `180` (a player on a controller: a half turn in a second) | degrees a second, `30` to `3600`, or `"instant"` (mineflayer's own: the facing changes at once). Every turn is made a step each game tick at that speed, the fight's and the reflexes' too, so no look is a free look round |
| `sight_distance` | `"server"` (whatever is loaded) | a number of blocks |
| `entity_distance` | `64` | blocks |
| `hearing_radius` | `16` | blocks |
| `route_planning` | `"seen"` | `"all"` (routes are planned over every loaded block, as stock Mindcraft does) |
| `interact_through_walls` | `false` | `true` (keeps the reach limit, drops the "in view" rule) |
| `reach_blocks`, `reach_entities` | `"survival"` (the game's own: 4.5 and 3 on Java, 5 and 3 on Bedrock) | a number of blocks |
| `slash_commands` | `false` | `true` |
| `slash_allowlist` | `["tell", "msg", "w"]` | a list of command names |
| `cheat_mode` | `false` | `true` |
| `generated_code` | `"wrapped"` | `"off"` (refuse to write code), `"raw"` (stock behavior, for measuring only) |

A misspelled switch is an error at startup, not a rule silently left on, and so is a number out of range: a
negative hearing radius, or a field of view outside the game's 30 to 110 degrees (other than 360).

**Why switches:** to measure what a "cheat" is worth. Run a task under strict, then again with one switch
flipped, and compare. When a strict run fails, flipping switches one at a time shows which limit caused it.

**Two things a switch can't do.** It can only loosen what the *bot* filters, so `ores_through_walls: true`
changes nothing on a server whose anti-xray never sends buried ore. And `cheat_mode: true` only matters on
a server where the bot is an operator.

## Known Limits

Fair play is honest about what it doesn't cover yet:

- **Route planning is optimistic, and pays for it sometimes.** The bot may dig into a hill expecting it to
  be thin, or walk up to a drop it could not have known about and turn aside there. Having started to
  dig, it tends to keep digging: at every step the rock ahead is again believed to be as thick as what
  is in view.
- **Open air the bot looked through is kept only for the session.** World memory keeps the blocks, and
  knows the air over ground the bot looked down on. A drop whose bottom it never saw is remembered until
  the bot restarts, and then met again.
- **Without world memory the bot forgets a wall once it is out of view,** and may walk back to it.
- **For planning, "in view" reaches 24 blocks,** as far as the bot looks around. A wall across an open
  field is planned for when the bot is that close, not from the far side of the field.
- **The walking still reads the real blocks:** where exactly to stand on a step, and whether a jump can
  be made. So does the pathfinder's test of whether a block to be mined, or a spot to build on, could be
  reached from where a route would end. The target itself was seen; the cells between are not asked of
  perception.
- **The pathfinder isn't held to the reach rule.** It digs and places from its own timer while carrying
  out a walk that was itself checked. The combat plugin, which also swings from its own timer, is held
  to a lighter form of it: its target must be within reach and have been in view within the last second.
- **Told a spot by its coordinates, the bot looks from at most three blocks away.** A block still hidden
  from there (buried a little deeper) is refused as unseen; the bot doesn't dig its way down to look.
- **`!digDown` digs its staircase the way the bot happens to face,** not a way it chose for being safe.
- **The vision camera (`allow_vision`) is Mindcraft's own:** 75° tall on an 800 by 512 picture, about 100°
  across, against fair play's screen of 70° tall at 16:9, about 102° across. Across it is the same; it shows a
  few degrees more above and below.
- **Good-neighbor rules** are part built: the bot doesn't break other players' builds
  ([good-neighbor.md](good-neighbor.md)). Not looting their chests and not hurting their animals are planned,
  and `protect_chests` and `protect_animals` are reserved for them.
- **The code runner isn't a CPU sandbox.** Model-written code that loops forever without waiting stalls
  the agent. Keep `allow_insecure_coding` off unless you need it.

## For Developers

What the bot sees and hears is [perception](perception.md), a module of its own in `src/agent/perception/`:
the sight geometry, the one place that reads raw world data, and the rules of sight. World memory and
corridors use it with fair play off too. Fair play is the rules on top of it, in `src/agent/fairplay/`:

| File | What it is |
|---|---|
| `policy.js` | Turns the settings into one frozen object of rules: perception's rules of sight, and fair play's own |
| `fair_queries.js` | The provider plugged into `world.js`, where the through-walls switches are applied |
| `reach_guard.js` | Reach and line of sight for clicking, digging, placing and hitting |
| `dig_aim.js` | Where the crosshair goes to dig a block: the nearest part of it in view, as a player aims |
| `fair_legs.js` | What the pathfinder is told while it plans a route, and the watch on the way ahead |
| `fair_bot.js`, `code_runner.js` | The stand-in bot and the compartment for model-written code |
| `commands.js` | The "not found means not seen" sentence added to an empty-handed search. `!recall` comes with world memory |
| `install.js` | Switches all of the above on for one agent |
| `wiring_check.js` | The check at each spawn that a buried block is unknown to `world.js`, so a wiring mistake can't fail open |

**What depends on the edition of the game.** How block states are numbered, how a chunk section lists the
blocks it holds, which sounds the server sends and how it tells the bot it is an operator are asked for by
name from the edition seam (`src/agent/edition/`), never read straight from game data, chunks or packets.
Sight's tables, the block search, hearing and the operator check all go through it, and so do world memory
and chest sorting. [`edition-seam.md`](edition-seam.md) lists every question with Java's and Bedrock's
answers, and says when new code has to ask it.

**How it hooks into Mindcraft.** Nearly every search in Mindcraft goes through `src/agent/library/world.js`.
Those calls now pass through one swappable provider (`world_queries.js`), and fair play installs its own.
That is why commands, skills, reflexes and prompts all became fair without being edited one by one. Every
edit to a Mindcraft file is listed in [`core-hooks.md`](core-hooks.md).

**How route planning hooks in.** The pathfinder's `Movements` class reads the world in one method,
`getBlock`, and every route search by every skill and plugin goes through it. `fair_legs.js` replaces that
method on the class at run time, for bots under fair play only, and answers from perception (`believedAt`).
No file of the pathfinder or of Mindcraft is edited. The rules for what can be walked through or stood on
stay the library's: its own `getBlock` is run on a copy of the `Movements` object whose `bot` answers from
what the bot believes. Two more methods are wrapped: `getNeighbors`, to add level slantwise steps over
unseen ground, and `updateCollisionIndex`, so that only mobs the bot knows of are counted. See "Replaced
Pieces" in [`core-hooks.md`](core-hooks.md).

**Writing or porting a skill.** Plan walks with the pathfinder, never with a search of your own over
`bot.blockAt`, so that fair legs cover them. Find blocks and entities with `world.*`, never with `bot.findBlocks`,
`bot.findBlock`, `bot.nearestEntity`, `bot.entities` or `bot.players[name].entity`. A test
(`tests/fairplay_raw_search_lint.test.js`) fails the build if one of those appears outside perception and
fair play. Don't send slash commands, write the bot's position, or touch `bot._client`.

**Tests.**

```bash
npm test                                      # all unit tests; fair play's are tests/fairplay_*.test.js, perception's tests/perception_*.test.js
node tests/live/fairplay_scenarios.js         # the whole stack on a real server, about 90 seconds
node tests/live/fairplay_scenarios.js --no-world-memory   # the same, with world memory off
node tests/live/legs_scenarios.js             # route planning: a wall and a trench not seen from the start, and a long trip
node tests/live/look_first_scenarios.js       # skills given a spot look first; digDown's staircase; goToSurface
node tests/live/fairplay_perception_smoke.js  # perception alone on a real server
```

The live tests need Node 22, Java 25, and `MC_TEST_SERVER_JAR` pointing at a Minecraft 26.3 server jar
(`MC_TEST_VERSION` names another version, for a jar of that version).
They start their own throwaway server, build each scene from the server console, and make no model calls.
`tests/live/fairplay_perception_bench.js` times perception on a world of normal terrain from a fixed seed, and
compares the timings with the last release's in `tests/live/perception_bench_results.json`. It is run once per
release, with `--record` to save the new result; `--port=N` times against a server already running instead.
