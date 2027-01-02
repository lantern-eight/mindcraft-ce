# Route Planning

The pathfinder turns "go there" into steps. Stock, it plans over every loaded block, so its choice of
route uses caves the bot has never entered, knows how thick a hill is before digging into it, and steps
round lava that is still behind rock. This fork's legs (`src/agent/legs/`) have it plan over **what the bot
has seen**, look at the way ahead as it walks, and price the steps a player would think twice about.

## When It Is On

The legs have no setting of their own. Two things put them on a bot:

- **[Fair play](fair-play.md)**, unless its `route_planning` switch is `"all"`. A route is then planned over
  what the bot has seen and remembers, as the rest of this page tells.
- **[Corridors](corridors.md) with fair play off.** The legs are given a view that sees every block the
  server has sent, so a route is planned over all of it, as the stock pathfinder does, and the legs bring what
  they add to it: the look at the way ahead, going round what failed, the prices, and knowing when the bot is
  underground.

With neither, travel is stock Mindcraft-CE's.

## What a Route Is Planned Over

What the bot knows comes from [perception](perception.md):

| A cell that is | Counts as |
|---|---|
| In view right now (within 24 blocks), or touched | The block that is there |
| Seen before | The block as it was last seen. This is [world memory](world-memory.md): without it only what is in view is known |
| Seen to be empty, now or earlier | Air |
| Never seen | **Open ground:** the bot may walk through it and may stand on it |
| Never seen, near the bot (within 16 blocks), whose first cell seen straight below it (up to 8 down) is open air | **Open air:** the bot may walk through it, but it bears no weight. Ground doesn't hang in the air: a player on a pillar they built sees the drop round it. Taken for open ground, each cell beside the pillar's top that the bot looked at turned out to be air, the route moved to the unseen cells a level higher, and the bot built higher and higher into the sky |
| Never seen, while the bot is underground | **Rock,** like the ground the bot stands on, which a route digs through (standing on something built, a dungeon's cobblestone floor, like the nearest natural ground it has seen within eight blocks). Down in a cave the open space is the cave the bot can see, and the rest is rock; taken for open ground, the rock it hadn't seen made tunnels that weren't there, and a bot climbing out of a cave planned through them, dug in, and planned again, for minutes. Underground is where it is dark over the bot's head and it sees no daylight anywhere near, as a player sees it go dark in a cave: no sky light where its head is, and none in any of the open cells it has seen within twelve blocks. Java's server sends that light; a Bedrock server sends none, so there it is worked out from the blocks, as the game does on the player's device: straight down from the sky, then spread sideways, so a cell under a ledge is lit as on Java. In the Nether and the End there is no sky to go by, and a high hall and a hollow deep in the rock may get the same answer: there it goes by the roofs the bot has seen, within 24 blocks over a cell. Judged on Bedrock by roofs in the Overworld as well, a bot on the floor of a tall cavern, its roof out of sight, took itself for standing in daylight, and tunnelled sideways through rock it took for open ground. A bot that let water in by a hole it dug up into is underground still, until it has been out under the open sky: the daylight it saw through that hole is over the water, not over land at its own height. Taken for daylight near by, all the rock and pond bed round it was open ground, each route came up again a few blocks along, and the same pond came in six holes and more in one climb. A dark hollow under an overhang, a few blocks from open air, is not underground: a player in it sees the daylight outside, and judged by the bot's own cell alone, every unseen cell turned to rock with each step into such a hollow and back to open ground with each step out, and the bot went in and out of it for whole trips. Daylight the bot has seen is kept in mind as it goes: the lit cell it last found counts as near until the bot is more than sixteen blocks from it any way, up a climb too, and a bot that has gone past that stays underground until the light is within twelve blocks again. Without that the answer turned on which cells the bot happened to sample at each step, and a bot climbing a dark notch in a mountainside took the ground it hadn't seen for rock three blocks up it and for open ground three blocks back, and planned into the notch and out of it for a whole trip. A guess for planning only, like the rows below |
| Never seen, past the edge of sight, straight on from open space the bot sees | **Open ground,** underground too, up to about as far again as the bot can see: a tunnel or cave seen to run on to where sight gives out goes on past it, as a player takes a tunnel fading into the dark to go on. Taken for rock there, the far end of a long tunnel was solid to the route, which went back the way the bot came and dug through the wall beside it. Only past the edge of sight: a cell nearer that the bot doesn't see is hidden behind something. The edge is where it was when the bot last took stock of what it knows, a moment ago, not where the steps it has walked since would put it. And only from open space within sight, of that spot or of where the bot stands now: open space the bot remembers from farther off than it sees starts no such run, so what it took to lie behind that stays as it was. The rock round the tunnel and under it stays rock |
| Never seen, under water or lake ice the bot has seen | **Water.** A frozen lake goes on under its ice: taken for open ground there, or beside the bank for the bank's rock, the cells under the ice were a floor to the route, and bots walked in under the ice and drowned. A lake's surface hides its depth, and a person takes it for deep water, not for a floor just under the surface. So a way across swims at the surface, or goes round when that is quicker. Under brittle ice it is the same: the water it froze out of, or a crevasse, which is a few blocks of air and then water, and no floor either way |
| Never seen, right over falling water the bot has seen, on a climb out of a hollow | **Water.** Water falls from water, and from the foot of a waterfall in a shaft its top is seldom in view. Only on that climb, which may swim up it |
| Never seen, level with lake ice the bot sees beside it, over water | **That ice.** A frozen pond's ice is a sheet, and a swimmer under it sees the sheet round them and not the piece right over their head. Taken for open, that piece was a hole to swim up through: the bot rose into the ice and lost seconds of air before it planned again and broke it. Only the cells right beside ice in view, and only over water (seen, or never seen either): the bank beside a pond is not ice. Brittle ice lies in a sheet the same way |
| Never seen, walled in by natural ground the bot has seen, with no air seen beside it | **That ground.** Nothing could be seen past it: it is the rock behind a face the bot saw. Taken for open ground, a staircase dug up out of a cave went into rock the bot had no way to see until it had dug to it, and the bot pushed against it again and again. Air the bot looked across is seen, so a cell with open space beside it is not walled in. Like the row below, a guess for planning only |
| Never seen, behind a face of natural ground the bot sees | **That ground,** up to eight blocks behind the face: natural ground stands between the cell and the bot's eye, as a person takes a cliff to be solid behind it. Taken for open ground, the inside of a mountain was a cave to the route, and bots at its foot dug into the face for whole trips. Past eight blocks, and above the line of sight, it is open ground again. Only behind a face: rock that is rock just because the bot is underground (the last rows) starts no such run, so it is open ground again when the bot comes up. A guess for planning only, like the rows below |
| Never seen, beside open space the bot has seen that has no daylight and a roof of natural ground | **Rock,** like that roof, wherever the bot stands. A cave seen from outside ends where the bot's sight of it ends, as it does once the bot is inside (the row on being underground). Taken for open ground from outside, the unseen inside of a cave under a mountain was the short way through it; two steps in, the bot was underground, the same cells were rock, and no way on was left. A player takes a dark hole for a hole, not for a pass. The roof is one seen over that open cell or over an open cell next to it, since a look across a cave takes in its ceiling here and there. Under leaves, glass, ice or anything built nothing is taken: past the seen part of a wood or a house is more of it. A guess for planning only |
| Never seen, four blocks or more under the spot where the bot was underground last, while it is within sixteen blocks of that spot and not under the open sky | **Rock,** as it was down there. Near the top of a stair it digs up out of a cave, daylight falls in through a hole or through the water of a pond, and the bot is no longer underground: the land beyond it, at its height, is open ground again. Taken for open ground too, the land it had come up through led the way on back down the whole stair and out under the hill, and once it was down there it was rock again, and the bot climbed back up. Out under the open sky, land that falls away is open ground as ever. A guess for planning only, like the rows below |
| Never seen, under natural ground the bot has seen | **That ground.** A person knows there is more earth under the earth they walk on; taken for open ground, it made a tunnel as cheap as a walk. Natural ground is stone, dirt, sand and the like (the sulfur and cinnabar of the sulfur caves too), and the packed and blue ice of an iceberg: not leaves, wood, lake ice, snow or anything built, which stand over open space or water. It is a guess for planning ahead only: a step next to the bot, a jump and a drop need ground it has looked at, as the top of an overhang hides the drop under it |

Open ground is the optimism a person walks with on the surface: "I have not been over that ridge, so I will
assume I can walk there, and look when I get to it."

- **But it doesn't drop onto ground it hasn't seen.** A step down to the side is planned only when the ground it
  lands on has been seen. The cells just under an edge are hidden by the ground the bot stands on, so a person
  looks over before they step off; taken for open ground, they had the bot step off ledges and cliffs. Level
  ground and climbing up stay optimistic. Digging out the block under its own feet is planned only onto ground it
  has seen (back down a pillar it built, say): what is under that block is out of sight until it is gone, and a
  player doesn't dig straight down. Coming back down to a deep cave, bots dug straight down from the ground over
  it, into its roof, and fell forty blocks to their death. It digs its way down by steps instead, as a player
  does: underground, or heading for a goal deep in the ground (under height 40 and 24 or more below it), a step
  down a block to the side that digs out the cell it goes into may land on ground not yet seen. A staircase begun
  that way is gone on with when the goal comes nearer than that, while the bot is still above the goal and on its
  way down (each time, within 24 blocks across of where it was the time before): the stair is open to the sky
  behind it, so the bot in it is not underground. Once that block is gone the floor under it is in view, and the
  walk looks at the step again the moment the dig ends, before the bot steps down: a step that opened onto a cave,
  or onto lava, is planned again. Only down as far as the goal: a player digs down to get lower, and coming up out
  of a cave, bots whose routes dug down through unseen rock below the goal spent their trips there instead of
  going back the way they came in. Not on the surface otherwise, where the ground under a hillside is only guessed
  at: with each cell of it a way down, routes at the foot of a mountain dug and wandered for minutes. A step
  straight down with nothing to dig, next to the bot, is a drop too, however deep: down a column of cells never
  seen beside the rim of a drop, each taken for ground to stand on and then stepped through, a bot fell 28 blocks.
  Far ahead it stays, as the way a route goes downhill over land not yet seen.
- **Up through the ground it digs by steps too, never straight up.** What is over the block above the bot's
  head is out of sight until that block is gone, and sand or gravel there falls on the bot, as lava or water
  pours in. A player digs a staircase up, as down, so what falls lands on the step ahead, and is dug again
  there until it stops falling. Building a pillar up an open shaft digs nothing, and stays. So does breaking
  the ice over water the bot is swimming in: a swimmer has no stair to dig.
- **Nor onto a spike.** Pointed dripstone, the sulfur spikes of sulfur caves and the icicles of ice caves are never ground a step lands on:
  a spike's top is a point, and one hanging from a roof can be stood on only once the block it hangs from is dug,
  when it falls, with the bot on it. Digging down through a cave's roof onto a spike it had seen from the cave
  below, a bot fell fifteen blocks and the spike killed it. A remembered spike doesn't say which way it pointed,
  so the rule goes by name. The look at a step just dug holds to the same: a spike the dig uncovered under the
  step hangs from the block that was dug, so the route is planned again before the bot steps in. A staircase
  dug down by `!digDown` holds to it too, for both spikes: it steps into a cell only with ground under it, and
  a spike is not that ground.
- **And it looks where it puts its feet.** Open ground is trusted only while it is still a few steps ahead:
  a step within three blocks of the bot must land on ground it has seen. Through a player's screen the
  ground beside and behind the bot is out of view, and a route that turned that way had the bot walk off
  the rim of a shaft at its own level, onto air it had never looked at. A step on from a cell within those three
  blocks that the bot drops down to counts as next to it too, however far the step itself is: from the first drop
  the bot is in the air until it lands, and can't stop or look again. Sprinting down a slope to a canyon, a bot
  dropped two steps and ran on from the second onto ground taken to lie behind the rim's face, a step further on
  when the route was planned, and fell sixty-eight blocks. A step that digs its way or places
  its own ground, and swimming, are left alone, and so is a search that only asks whether there is a way to a mob: it is not walked. So is a step whose ground is still over the bot's eyes: up a
  ladder, under the lip of the ledge it leads to, the top of that ground is hidden by its own edge, and the
  bot sees it as it comes up over it. So, until it comes into sight, is a level step (or one up) onto ground the
  bot can't see from where it stands, whichever way it turns: round the bend of a corridor the floor is hidden
  by the corner of the wall until the bot is at the bend, and with that step refused, a bot two blocks short of
  a bend it had never looked round had no way on. A player walks up to the corner and looks round it. Only a
  block the bot has looked at, and can't see through, hides the ground; a line through a cell it hasn't looked
  at is one it might see along. The route walks the bot up to where the ground comes into sight, and from there
  the step needs the ground looked at like any other: the look at the way ahead finds it, and the step is weighed
  once more as it begins, before the bot moves, and planned again with the bot standing where it can see it. A
  walk that then finds no way at all, with steps beside the bot refused for ground it could see from where it
  stands and hasn't looked at, looks at that ground, the nearest first and each once from where it stands, and
  plans again, whether a skill sent the walk or a reflex did. A step off a rim refused this way has the bot look over it, and
  when the foot of the drop stays out of sight past the rim, that stretch of rim is a drop with an unseen foot
  for a minute: no step into it under the rim, down off the rim or along under it, lands on ground the bot
  hasn't seen, near or far, and the route goes down some other way. A way down a few steps ahead onto ground
  not looked at is looked at before the bot gets there, once from where it stands, and held the same way when
  its foot stays out of sight: building out over a drop, each placed block plans again, and each route went down
  a few blocks past its end, never near enough to be refused, so the bot built on into the open air. A jump across a gap (the pathfinder jumps up to four
  blocks) lands only on ground the bot has seen, however far ahead it is, and is made only over a gap with a
  floor seen not far below it (the pathfinder's own drop height): a jump can fall short. It never jumps up a
  block across a gap, or from a low block (a slab, an ice crystal) to higher ground, which the bot misses
  often, and every jump costs a couple of blocks' walk more than the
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
  again as each patch of ice came into view, until the bot was out of breath. And sent to a goal more than
  30° up from its eyes, it looks up toward it, once from where it stands: the room over the steps of a
  staircase is over the top of a level screen, and underground what is out of view is rock, so the route dug
  its own way up beside a stair that stood open. Every walk sent to the
  pathfinder begins with these looks, a walk to a drop to pick up as much as a walk to a place, and exploring
  looks the same way before each leg. A trip that looked before it planned its route walks on that look: it
  isn't made again as the walk begins.
- **Hurt, it takes no way down that would cost its last health,** with a block to spare: at one health a drop of three blocks
  is refused, at two a drop of four. Water at the foot makes any drop safe.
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
  death. A player goes up beside a waterfall, not in it. Only a walk out of a hollow or a hole
  ([corridors.md](corridors.md#down-in-a-hollow)) swims up one, no taller than sixteen blocks: the water that pours into
  a hole is often the one way out of it for a player with nothing to dig or build with. A waterfall the bot has seen stays one when it is out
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
- **It looks at a block before it digs it on a guess.** A route digs through cells the bot has only guessed
  at: rock taken to go on behind a face, or to fill what it hasn't seen underground. When a step within six
  blocks digs such a cell, and nothing the bot knows of stands between its eyes and the cell, it glances at
  it first, as a player looks before they dig: the walk's look takes the pitch of the cell for half a second,
  once from where the bot stands. When the cell turns out open, the route is planned again with what was
  seen. Up a long staircase the look before the walk reaches only the first steps, and the room over the
  rest is checked this way as the bot climbs. A cell behind rock the bot has looked at is dug as planned.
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
- **It keeps to the route it walks until a new search leads as near the goal.** Each block a route digs starts the
  search over from the ground as it is now, and what a search has in its first moments is the way to the nearest spot
  to the goal within a step or two, often straight back where the bot came from. Walked at once, that had a bot under a
  far goal dig out the block it stood on to go round, set it down again and stand on it, over and over for minutes.
  A player who has just cleared the next step of their way takes it. A search that ends has the last word.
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
  there. So is a stair dug by hand, at seven seconds and more a block: that time doesn't count, once the block is dug.
  Along [a way it remembers walking](world-memory.md) a dead end costs nothing: a tunnel it worked its way
  up through for minutes is where it got no nearer, and is still the way back down.
- **When the route is planned again for something it has just seen, it keeps to the way it was going.** Steps on
  the route given up cost a quarter less, so the new route goes round what changed and carries on, unless
  another way is clearly better. Over ground not yet seen every route is a guess, and without this the bot
  turned from one guessed way to another and back, at a mountain's foot for minutes.
- **Only mobs the bot knows of** make a route cost more.
- **A climb up vines costs more,** about six blocks of walking a block up. Vines hang off tree trunks and
  cliffs into leaves and overhangs, and the top of them is seldom a way on: a route went up the vines of a
  dark oak's trunk, found nothing at the top, and the bot slid back down, over and over. A player climbs a
  ladder to get somewhere, not the vines on a tree. Where vines are the only way up, a route still takes them.
- **A step onto farmland costs more,** about three blocks of walking, and a step or drop down onto it, or a
  running jump that lands on it at the level it left, about sixty more (the pathfinder's own `trampleCost`):
  a player walks round a field, and a landing from more than half a block up tramples farmland back to dirt
  and uproots what grows on it. A jump up onto it doesn't. Where a field is the only way, a route still
  crosses it on foot.
- **Digging through something built costs more,** about forty blocks of walking a step: planks, bricks,
  cobblestone, whatever no world makes by itself. A bot with an axe is through a wooden wall in a second, and went
  through it with the door a few steps round the corner. A player uses the door, and so does the bot now, unless the
  way round is much longer or there is none. Ground, ores and trees cost what they did (a log counts as a tree's by its
  name, so a wall of bare logs isn't held to be one), and so does digging straight down, which is how the bot takes
  its own pillar down. This says only which way is chosen: whether a build may be broken at all is the
  [good-neighbor](good-neighbor.md) rule's to say, and with `protect_builds` on it may not.
- **A drop of two blocks or more costs more,** about eight blocks of walking: it is a way the bot can't
  climb back up. A one-block step down near by is taken instead, so the way back is the way it came. With
  no other way down, it drops.
- **Swimming under a roof costs more,** about eight blocks of walking a step: under ice, with water over its
  head and no air to come up for, a player swims a block or two, not across a frozen lake.
- **A dig made from water costs what it takes there.** The pathfinder prices a dig by how long it takes on dry
  ground. With the eye under water it takes five times as long, and floating with the head out, with nothing to stand on,
  five times too; both at once, twenty-five times. A tunnel dug out of that water fills with it as it is dug, level and down, as far as water
  runs (seven blocks), so its next blocks are priced as dug under water too. A block up it fills too, while the
  pond's own water stands beside the cell: a stair dug up through a pond's wall stays under water as high as
  the pond does. And each flooded cell of the tunnel is water with rock over it, so it costs what a step
  swimming under a roof does. A block that takes longer to dig with the head under water than a breath lasts (fifteen
  seconds) is no way at all: stone by hand, above all. The ice over a pond is the exception, being the one way out of it. From the floor of a frozen pond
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
  within reach) before it goes anywhere; once the plug is in, it is planned once more. Where the block goes
  is worked out as each route is taken up, for a few seconds: a bot that stood in the cell as the water came
  plugs it once it has stepped back, and a block the server refused is tried again, against another side of the hole. A side
  turned to the bot's eye comes first: under a hole in its roof, the top of the block below is over its eyes, and nobody can
  click it from there. A walk that ends with no
  way found, so with no route for the plug to go on, puts it in by hand, against the first side of the hole that
  is in the bot's view, and plans again. For ten minutes after, the cell is not dug again, nor is any block within eight blocks of it at that height, a block over it or two
  under it: the bot saw the lake come in there, so it knows a lake is there, as a player who just plugged such
  a hole would, and comes up well clear of it. A hole says a lake is there and not where it ends, so eight
  blocks is a pond's worth, and no more for a second hole near the first: under ground full of flooded caves
  each hole is into another small water, and ground kept ever wider for them left a bot nowhere to come up
  within thirty blocks. Nor does the ground kept reach the goal: it stops three blocks short of the goal's
  column (never less than three blocks round the hole), since wherever the water is, the bot has to come up
  by the place it is going to. The two blocks under are kept because a bed of sand or
  gravel comes down into what is dug from under it, and the water follows. Lower than that the ground is dug
  as anywhere, and the way down there is from where the bot stands: a block with air the bot has seen a few
  blocks straight over it is under its own tunnel, not under the lake, so it may be dug, and by a hole a route
  may dig steps down along the tunnel's floor, whatever the goal's height, until its head is under the ground
  kept. Without that the only way lower was back down the stair the bot came up by, thirty blocks behind it
  after a few holes. A bot that dug a stair up under a pond fifteen blocks across tried the pond's bed again every
  four blocks along, each hole a plug and a flooded tunnel, until its time ran out. That is a rule, where other water near a dig
  is a price, because a price doesn't hold a bot underground: a search for a far goal seldom ends there, and
  the bot walks the part of a route found so far, which leads to wherever the search has got nearest the
  goal, whatever it costs. A rule can shut a bot in, where a price can't: in a pocket under the bed with its
  way back filled by the sand that came down, every block round it is one it may not dig. When a search from
  inside that ground finds no way at all, the ground is open to digging again as high as the bot's head, so it
  digs out level or down, and still not up into the bed. Only once the water the hole let in has had a few
  seconds to run off, though: while it runs down the bot's own stair, every search finds no way, since a
  route steps down no stair that is under water, and the bot is not shut in, only wet. A walk that finds no
  way then waits out those seconds and plans again, as a player lets a stair drain before going back down it
  (only for a hole that is shut: nothing runs off while one is open, and the bot under it is in the water). The water
  it remembers on its stair from a hole it has shut counts as gone after those seconds, seen or not, until it sees water there
  again: the bot is often up and away by then, and its way home led through water that was no longer there. With no block to place, or nothing to put one against, the new route goes without the
  plug. Water from the hole runs on, down into what the bot dug a moment before and into what it digs beside
  the water after: that is the same water, and nothing is done about it (a cell dug with running water known
  beside it, or within three blocks of a hole just opened, level with the hole or lower). Once the bot has plugged the
  hole, only water lower than it is still that hole's: water that comes in level with the plug is another
  hole in the lake's bed, and is plugged too. A lake's own still
  water beside the cell is no such thing: dug into from the side, the lake is let in, and plugged. A bot that
  dug up into a frozen lake dug on along its own flooding tunnel, under the water, and drowned. Ice the bot
  breaks over water turns to water (on Bedrock Edition by way of air), and that is not water breaking in:
  plugging it, a bot under a pond's ice shut its own way out. Nor is water that runs into a block the bot dug
  with its head under water: that is the water it swims in, and a block put there keeps nothing off it.
- **Dark ground costs more,** on every step: where no lamp lights the ground and the sky's light is too dim,
  hostile mobs spawn, and a player can see where it is dark. A lit way up to about twice as long is taken
  instead. It is a price, not a wall: with no lit way, or at night when it is dark everywhere, the bot still
  goes, and one already in the dark can always walk on. On Java the light is the one the server sends with
  the chunk. What changes near the bot after that it leaves to the player's game to work out, so two things are
  judged by eye: the sky's light counts as full over ground with no roof the bot has seen over it, as in a pit dug
  since, and a lamp set down since, a torch of the bot's own among them, lights the ground round it. Ground roofed
  over since still counts as lit by the sky. A Bedrock server sends none: the sky's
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
- **Brittle ice costs more the further it has cracked, and ice cracked through is no step.** Brittle ice is
  the roof of an ice cave's crevasse, level with the floor, and what water turns to beside blue ice. It cracks
  a stage the moment a player or a mob comes to stand on a block of it and a stage more for every 1.2 seconds
  they stay, and gives way after three stages, cracking the ice beside it as it goes. The cracks show and never
  mend, sneaking makes no difference, and under a crevasse's ice are a few blocks of air and then water,
  between walls with no way up. The pathfinder and the bot's physics take it for a floor like any other. So a
  step onto brittle ice the bot has seen costs about eight blocks of walking on top, and as much again for each
  stage it has cracked: a way round on firm ground is taken when there is one, and where there is none the bot
  crosses in one go, which costs each block one stage. A step onto ice cracked through is not planned at all:
  it would break at the touch. A slantwise step past its corner is charged like a step onto it, as the body
  stands on that ice for a tick and cracks it. Each block dug or set down from where the bot stands on brittle
  ice costs eight more too, since that is work done standing still. Ice the bot only remembers is priced as whole:
  memory keeps a block's name, not its cracks. And a bot left with nothing to do on brittle ice steps off to
  the nearest floor that holds (`self_preservation`, [`core-hooks.md`](core-hooks.md) hook 87). On a
  Bedrock server (1.26.71) the ice keeps the same clock, block for block, so one rule serves both.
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
- **So does a step under an icicle a lamp has lit.** A hanging icicle (an ice cave's, on both editions) breaks off
  once the block light in its own cell is 5 or more, every piece but the one that holds to the roof, at a moment of
  its own in the next few minutes, and what it lands on is hurt by 6 for each block it fell past the first:
  dead, from five blocks up, with no armor. So the cells under a hanging icicle the bot has seen, lit to 5 by a
  lamp it has seen (a torch, a lantern, lava: any light of 8 or more), cost a step about ten blocks of walking
  on top, like the others that hurt. The light is reckoned from the lamp, one less a block, round walls and not
  through them (`src/agent/library/icicle_falls.js`). An icicle one block long never falls, and nothing is priced
  under it. The torch mode leaves no torch where it would light one (`world.shouldPlaceTorch`), and an idle bot
  steps out from under one (the `self_preservation` mode).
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

## The Files

| File | What it is |
|---|---|
| `fair_legs.js` | What the pathfinder is told while it plans a route, the prices on its steps, and the watch on the way ahead |
| `stretches.js` | A long walk made a stretch at a time, when corridors are off |
| `points.js` | The slot the bot's legs are asked at (`LEGS`, through `fairLegsOf`), by the skills and the other modules |
| `slow_digs.js` | The time a bot spends on blocks that take it seconds each, which whoever waits for it to get on leaves out |
| `long_walk.js` | What every way of making a long walk shares: which goals lie deep in the ground, the way back out to daylight, and why each long walk ended |

**How it hooks in.** Every route search, by every skill and plugin, asks the pathfinder's `Movements` class what is
in a cell, which steps lead on from it, whether a block may be dug and where the mobs are.
`src/agent/library/route_search.js` stands in for those four methods on the class, once, and asks each at a point of
the bot the search is for ([framework.md](framework.md)). `fair_legs.js` answers there (`walkOnLegs`), from
perception (`believedAt`), for a bot that has the legs. No file of the pathfinder or of Mindcraft-CE is edited. The
rules for what can be walked through or stood on stay the library's: its own `getBlock` is run on a copy of the
`Movements` object whose `bot` answers from what the bot believes. To the library's steps the legs add level
slantwise ones over unseen ground, and only mobs the bot knows of are counted. See "Replaced Pieces" in
[`core-hooks.md`](core-hooks.md).

The legs import the [edition seam](edition-seam.md), the points they stand at, the pathfinder and the skill library's lists
of blocks (what is natural, what is no ground, what icicles do), and are handed the perception to plan from. They import nothing from fair play.

Tests are `tests/legs/*.test.js` (`legs_imports.test.js` keeps the legs, and every other module, from importing
fair play); `node tests/live/legs_scenarios.js` runs them on a real server: a wall and a
trench not seen from the start, water, ice, a pond dug into from underneath, a long trip, the bend of a
corridor never looked round, and a crevasse under brittle ice.
