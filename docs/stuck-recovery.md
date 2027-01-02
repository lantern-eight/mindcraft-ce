# Stuck Recovery

Stuck recovery is what the bot does when a walk isn't getting anywhere. A walk left to itself tries the same
thing over and over: it plans a route, fails, and plans the same route again. A player doesn't. They look
about, go back a little and try another way, and when nothing else is left they dig, and then they say they
are stuck. Stuck recovery makes every walk the bot's skills make do the same, one step at a time.

- [Turning It On](#turning-it-on)
- [The Two Ways a Walk Stops](#the-two-ways-a-walk-stops)
- [The Ladder](#the-ladder)
- [A Longer Drop](#a-longer-drop)
- [Digging Rock by Hand](#digging-rock-by-hand)
- [Taking Down Its Own Blocks](#taking-down-its-own-blocks)
- [Held In by Others' Blocks](#held-in-by-others-blocks)
- [What the Model Is Told](#what-the-model-is-told)
- [Limits](#limits)
- [Code Layout](#code-layout)
- [Tests](#tests)

## Turning It On

`stuck_recovery` in `settings.js`, on by default. `false` leaves walks as Mindcraft-CE has them: a walk the
pathfinder can't make fails, and one it can't finish keeps trying.

It works with fair play on or off, and needs nothing else from this fork. With fair play on, or `corridors` on
without it, the routes it opens are planned by fair legs like any other, and a place the bot backed out of is one
its legs go round for a few minutes.

## The Two Ways a Walk Stops

- **Shut in.** The pathfinder finds no route at all: nothing the bot can walk, climb, swim, build or dig with
  its tools leads anywhere. A bot with no pickaxe that has dropped into a hollow in the rock is the usual case.
  A walk never digs a block the bot's tools can't harvest (digging it would waste it), so stone holds a bot
  with empty hands.
- **Stuck.** The bot has a route and can't take a step of it. The pathfinder gives a step up as stuck when
  the bot has stood at it for a few seconds, and plans again, usually the same route. Three of those at one
  place, within six blocks of each other, and the walk is taken for stuck.

A walk that fails for any other reason (a search that ran out of time, a goal that changed, an interruption)
fails as it always did. One that is told to stop is over, whatever it was at: whoever runs a trip stops its walk so when
the bot is hurt, say.

## The Ladder

Each rung is tried once, and then the walk is made again.

| | Stuck | Shut in |
|---|---|---|
| 1 | **Look round.** One full turn on the spot, a quarter at a time. With fair play on, the bot now knows what is beside and behind it | **Dig rock by hand, and take down what the bot built by itself** ([below](#taking-down-its-own-blocks)) |
| 2 | **Back out and go round.** The bot walks back ten blocks the way it came, and where it walks on fair legs (fair play, or `corridors` without it), they take the spot for a dead end for three minutes: the next route goes round it where it can | **Take a longer drop**, one that costs a heart and a half at most ([below](#a-longer-drop)) |
| 3 | **Dig rock by hand.** For the rest of this walk, a route may dig plain rock without a pickaxe | **Take the longest drop its health stands** |
| 4 | **Say so.** The walk ends, with a message that says where the bot is stuck, what it tried, and what would help | **Open what others placed around it**, when that holds it in on every side ([below](#held-in-by-others-blocks)) |
| 5 | | **Say so** |

The bot remembers the place it stuck at and the rungs it took there for five minutes. A later walk that
sticks within six blocks of that place carries on up the ladder instead of starting over. Where every rung
is taken, it digs by hand, as the walk before it was doing. Where a walk that was digging got nowhere, a
walk ends at once for a minute from then, however many end there meanwhile; after that the place is tried
afresh, since a block may have fallen or water flowed. Somewhere else, or later, or after a walk that
arrived, the ladder starts at the bottom.

The way back is the bot's own trail: the spots it stood on in the last few hundred blocks of walking, kept
while it walks.

While a rung is carried out, the bot's stuck recovery is in hand: the ladder holds the action manager's
`handlesStuck` flag, so Mindcraft-CE's `unstuck` mode, and a routed trip's own stuck watch (with Cartography's map
on), stand aside instead of taking the bot for stuck and moving it off partway through a look round or a walk
back. The flag goes back to whatever held it before once the rung is done, or to nobody if the action was stopped
meanwhile.

## A Longer Drop

A walk drops three blocks at most, the deepest fall that costs no health. On the last log of a trunk it has felled, four
blocks over the grass, or on a ledge, that leaves the bot with no way at all, where a player hops down. So a bot that is
shut in, and finds no way by digging either, may fall further, for that one walk:

- **First a little:** up to six blocks, which costs three points of health, a heart and a half.
- **Then as far as its health stands:** up to fifteen blocks for a bot in full health.
- **It keeps seven points of health at least.** A bot hurt worse than that takes a shorter drop or none.

The route still has to lead on from where the bot comes down, onto ground it has seen. With fair play on, the hold that keeps
a bot from walking off a high edge ([fair-play.md](fair-play.md)) lets go for as far as that walk may drop. A trip told not to
dig may drop too.

Digging comes first because over a cave a longer drop always leads on: down, to where no way leads out. A look for a way out
of a cave on foot takes no such drop at all.

## Digging Rock by Hand

Plain rock is worth nothing, and a few blocks of it by hand is a minute's work, so a player shut in by stone
punches out. The bot does that, and only that:

- **Only as a last resort**, for the one walk the ladder allows it on, or deep in rock. Every other walk digs only what the
  bot's tools can harvest.
- **Deep in rock, from the start of a walk.** A bot with the land's rock round it and no daylight near, in a cave or in a
  stair it dug, prices the rock on its way as soon as it has no pickaxe for it. A pickaxe breaks down there, with the stair
  the bot came by behind it: that stair leads out to the whole world, so no search would ever end with no way out, which is
  what the ladder waits for. The bot digs on by hand where that is shorter than walking round, a block at a time, until it
  has neither rock nor soil over it. What counts as deep in rock is what the legs have as
  [underground](route-planning.md#what-a-route-is-planned-over).
- **Past ore, and searches out of time.** A walk, by hand or with its tools, is planned again when it has to take itself off a block
  they would waste: ore it took for stone, or a cobweb. One that digs by hand is when a search runs out of time, too, as long as it
  has dug a block since. Given up for that, the trip went on in hops at the height
  the bot was at, and tunnelled along under the hill. Eight such ends in a row with the bot no nearer and no higher, and the
  walk is given up after all. A hop itself, which only aims for an x and z, digs nothing by hand from its start.
- **Never with its head under water.** Stone by hand takes longer there than a breath lasts, up to three minutes a block,
  so a route has no such dig ([route-planning.md](route-planning.md)): a closed pocket of water in the rock is no way up.
- **Not under the open face of a hill.** Under the open face of a hill it doesn't dig by hand: it takes the inside of a hill it hasn't seen for open ground,
  and would dig on and on toward it, by hand.
- **Only the rock the land is made of:** stone, deepslate, granite, diorite, andesite, tuff, calcite,
  dripstone, sandstone, red sandstone, terracotta, sulfur, potent sulfur, cinnabar, netherrack, basalt, smooth basalt, blackstone and end
  stone. Never ore, which would be wasted, and never cobblestone, bricks or anything else more likely to be
  part of something built.
- **As little as it can.** Each block dug by hand costs a route its digging time and five blocks of walking
  more, so the way out digs few blocks and walks wherever it can walk.
- **Up as well as along.** A block costs no more than 31 in all, however long it takes to dig. The pathfinder
  leaves out a step that costs a hundred or more, and a step up through solid rock digs three blocks: at the
  price of their time alone, those of stone would come to 71 and those of deepslate to 138, and a bot at the
  bottom of a hole would have no stair out.

The good-neighbor rules still hold: a block they protect is never dug, by hand or with a tool, save the bot's own
([next](#taking-down-its-own-blocks)).

**A pickaxe first, where the bot can make one.** Before the first rung that digs, a bot with no pickaxe to spare makes a stone
one from what it carries, and tries the walk again with it: three stones, two sticks and a table take it half a minute, and a
block of stone is then dug in a second. Deep in rock it makes one before it sets off, if it has none it may use on that rock,
and again with the first block it digs by hand, which is where the last one broke. A walk to the table in the middle of
another leaves that one what it may dig. In water it makes none: a table set down there is washed away. With `tool_care` off
it makes none at all ([tool-care.md](tool-care.md#the-next-stone-pickaxe)).

Routes dig up and along, never straight down, and never lower than where they lead: the floor of a pit is no way to the
surface, so a bot in one digs its walls.

A climb out of a hollow on a long walk ([corridors.md](corridors.md#down-in-a-hollow)) looks for a way on foot from
several spots before it digs: those walks have no digging rung either. A place where walks to a goal dug and found no
way is new to such a climb, which digs up.

A trip the model sent on foot only, or building but not digging ([trips.md](trips.md)), has no digging rung:
it looks round and backs out, and then says so.

## Taking Down Its Own Blocks

A bot that digs in for the night and closes the hole over its head has built something, and the
[good-neighbor rules](good-neighbor.md#the-bots-own-blocks) keep what it built standing. So a bot that is **shut in** may
take its own blocks down again, on the walk the ladder digs on and no other:

- **Only what it placed on its own idea.** A block it built for a player stays, and so does everything a player built and
  everything in a protected area. Without good-neighbor rules there is nothing to ask, and nothing changes.
- **A lid over its head first.** A route never goes straight up through a block, since what is over it is out of sight.
  A lid the bot put there itself it dug under, so it is opened before the walk is made again, and what it drops falls
  to the bot, which may need it to climb on. That is for a bot in a closed hole, a few cells at most: with room to walk about, its roof
  is not what holds it in. A lid with water or lava over it or beside it, or sand over it, stays shut.
- **As few as get it out.** Each block costs the route the time it takes to dig, so the way out goes through one wall and
  not two. A block of its own that its tools can't harvest (cobblestone, with no pickaxe) goes by hand, at rock's price.

Told by a dig that is refused, the model hears of it too: `You built it yourself: ... If it shuts you in, just
walk out (!goToSurface, or !goToCoordinates to a place outside): a walk that finds no other way takes down what it must.`

## Held In by Others' Blocks

A teammate can cap the hole a bot digs in, or close the wall of the hut it is in, and the good-neighbor rules would keep
it there for good. So where digging rock and taking down its own blocks found no way, the walk may open those too:

- **Only when it is held in on every side:** all it can walk to, without digging or building, is a spot the size of a hut's floor
  (80 cells at most) with no door. A bot that can walk about and only can't get to where it was sent, the inside of a
  locked house, say, opens nothing.
- **Whoever placed them,** with the good-neighbor rule `break_out` on, as it is by default. With it off, only what it knows was
  built for another bot; and when any of what holds it in was built for a player, that player has to say so (`!allowBreak`),
  and it opens nothing beside it either.
- **Never in a protected area,** and never a chest, a furnace or a bed.
- **Only what is round it,** within two blocks of where it can stand, and for that one walk.
- **It says what it broke:** `To get out I broke what someone else had placed: dirt at 14, 113, 0. Put it back, or tell them.`

## What the Model Is Told

The walk's own messages, in the action's output:

- `Stuck: backed out to try another way.`
- `No way on from here but a longer drop: taking one of up to 6 blocks if it leads out.`
- `No way out of here on foot: digging rock by hand, or taking down what I built, where nothing else leads out.` or
  `Still stuck: digging rock by hand where nothing else gets on.`
- `No pickaxe: digging rock by hand where no other way is shorter.`, once for a walk, with the first block a bot deep in rock digs
  so and no pickaxe made for it. `No pickaxe to spare: ...` where the bag holds one that is kept, or nearly worn out.
- `Still shut in on every side: opening as little as gets me out of what others placed around me.`
- When no rung is left, the walk fails with one of:
  - `shut in at x, y, z: nothing leads out, and digging rock by hand and taking down what I built found no way
    either. A pickaxe or blocks to build with would get out, or another place to go`. After drops were tried it says
    `nothing leads out, not even a drop of 15 blocks`
  - `stuck at x, y, z: looked round, backed out and tried another way, and dug by hand where that was
    possible. It needs a pickaxe or blocks to build with, or another place to go`

  Of a pickaxe and blocks to build with, only what the bot doesn't hold is named; holding both, it is told it
  needs another place to go. A model told it needs what it has goes for the wrong thing.
- On a trip told not to dig, the walk fails with `shut in at x, y, z: nothing leads out on foot, and this trip was
  told not to dig` or `stuck at x, y, z: looked round, backed out and tried another way, and this trip was told
  not to dig`.

## Limits

- Digging out by hand is slow: stone takes seven and a half seconds a block, deepslate twice that. A bot a
  long way under the ground digs for a long time, if it has nothing to make a pickaxe from.
- The route out is the pathfinder's: it digs toward the goal, not toward the nearest daylight.
- With fair play and `corridors` both off, or with fair play's `route_planning: "all"`, nothing makes the next route
  go round the place the bot backed out of, so backing out helps only when the world has changed meanwhile.
- A walk that isn't stuck by the pathfinder's own measure, but wanders without getting nearer, is not this
  module's business: fair legs take a place the bot goes round and round in for a dead end
  ([fair-play.md](fair-play.md)).
- Only walks made through `goToGoal` in `skills.js` climb the ladder. Code that drives the pathfinder itself
  (following a player, travel along a remembered trail) does not.

## Code Layout

| File | What it holds |
|---|---|
| `src/agent/recovery/install.js` | Turns it on for an agent, by its setting: the ladder as the walk's last resorts, its say over the bot's own blocks at the `PROTECTOR` slot, opening a lid over the bot's head, making a pickaxe, holding `handlesStuck` (`src/agent/action/stuck_hold.js`) while a rung runs |
| `src/agent/recovery/ladder.js` | The ladder: watches a walk, tells stuck from shut in, takes the next rung, remembers the place |
| `src/agent/recovery/hand_dig.js` | Which rock may be dug by hand, at what price, and for which walk, and whether that walk may take down the bot's own blocks |
| `src/agent/recovery/drops.js` | How far a bot that is shut in may drop, by its health, and letting a walk's routes drop that far |
| `src/agent/recovery/pocket.js` | Whether the bot is held in on every side, and by which blocks of others |
| `src/agent/library/last_resort.js` | The seam beside `skills.js`: `walkWith`, which every walk is made through, `wastedDigPrice`, the price of digging a block the tools can't harvest, and `digsByHand`, whether a walk is to dig one by hand from its start. With nothing installed they leave stock behavior as it is |

It is a module on the agent's list (`src/agent/modules.js`, [framework.md](framework.md)). The edits in
`skills.js` are in [core-hooks.md](core-hooks.md), number 39.

## Tests

- `tests/recovery/recovery_ladder.test.js`: the order of the rungs, the place remembered, what is left alone.
- `tests/action/action_stuck_hold.test.js`: the flag held while a rung runs and given back after.
- `tests/recovery/recovery_drops.test.js`: how far by what health, and a real route off a log four, six and nine blocks up.
- `tests/recovery/recovery_pocket.test.js`: what counts as held in, which blocks may be opened, and a walk that opens them last.
- `tests/recovery/recovery_hand_dig.test.js`: which blocks, for which walk, how far up under the soil, when a pickaxe is asked for,
  and a walk through `goToPosition` that digs out and one that doesn't.
- `tests/goto_dig_check.test.js` and `tests/goto_told_to_stop.test.js`: every walk takes itself off a block it would waste, and one
  told to stop ends there.
- Live, on both editions: `tests/live/travel_scenarios.js` (shut in by stone with and without stuck recovery,
  cobblestone left standing, and stuck against deep snow up to "says it is stuck") and
  `tests/live/legs_scenarios.js`, scenes 10 (a stone pit with empty hands, fair play on), 10b and 10c (left on a log four and nine blocks up) and
  10d (the only pickaxe wears out on the way through the rock under a hill), and
  `tests/live/night_scenarios.js` (sealed in by dirt the bot placed itself, for a player and for another bot, and in a hut
  somebody closed).
