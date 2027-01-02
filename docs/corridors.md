# Corridors

A walk to somewhere far off is planned twice, as a person crosses country. A rough map of the land picks the
way, the corridor; the bot then walks along it a short leg at a time, each leg an ordinary walk planned block
by block. What a leg shows goes back into the map, and the corridor is planned again.

- [Turning It On](#turning-it-on)
- [Why Twice](#why-twice)
- [The Tile Map](#the-tile-map)
- [What a Crossing Costs](#what-a-crossing-costs)
- [The Walk](#the-walk)
- [Handing the Trip Back](#handing-the-trip-back)
- [When a Leg Fails](#when-a-leg-fails)
- [Why It Is Fair](#why-it-is-fair)
- [With Fair Play Off](#with-fair-play-off)
- [With the Map](#with-the-map)
- [Limits](#limits)
- [Code Layout](#code-layout)
- [Tests](#tests)

## Turning It On

`corridors` in `settings.js`, on by default, with fair play on or off. Where fair play plans the bot's routes
(`fair_play` `"strict"`, or `"custom"` with `route_planning` left as it is), the legs are planned over what the
bot has seen. With fair play off, the bot walks on the same legs, which then plan over every block the server
has sent, as the stock pathfinder does ([With Fair Play Off](#with-fair-play-off)). `false` makes a long walk a
stretch at a time, straight toward the goal, under fair play; with fair play off, travel is then stock
Mindcraft-CE's.

`corridors_custom` turns one part of the map off:

| Key | Off means |
|---|---|
| `"heights": false` | The map knows only where the bot has walked and what failed, not the ground it has seen. It is also off without `world_memory`, which is where the ground it has seen is kept |
| `"far_view": false` | The map knows nothing of land the bot hasn't been near: no skyline |
| `"hand_back": false` | The walk goes on whatever changes on the way, and never [hands the trip back](#handing-the-trip-back) |

## Why Twice

The pathfinder plans over blocks. Under fair play it plans over the blocks the bot has seen and takes the rest
for open ground ([fair-play.md](fair-play.md)). For a goal a few dozen blocks off that works well. For one
hundreds of blocks off it doesn't: the search can't finish, and a walk made of straight stretches toward the
goal has no way to learn from the stretch that failed. At the foot of a mountain it tried the same face again.

A player doesn't plan a long walk block by block either. They keep a rough picture: the mountain is higher on
the left, the gully was a dead end, the lake lies that way, this is the way I came. They pick a way on that
picture, walk the next bit of it looking where they step, and change the picture as they go.

## The Tile Map

The picture is kept in tiles of 16 blocks. For a tile, the map may hold:

- **A survey made near by:** for each column of the tile, how high the ground the bot saw there stands, and
  whether it is water or lava, or a way someone laid (a path, a road, a bridge). It is read from world memory,
  for the tiles round the bot, before each leg.
- **A survey made from far off:** one height for the whole tile, and whether it is water. See
  [the far view](#the-far-view).

A survey made near by counts over one made from far off, unless it is thin: fewer than half of the tile's
columns, as when the bot stands at the foot of a face and sees the foot and nothing over it. A thin survey
leaves the tile at the height seen from far off, and adds what its own columns show of the way across.

And for a crossing from one tile into the next, in that direction:

- **Walked:** the bot crossed it on foot. A crossing made by falling counts one way only.
- **Failed:** a leg across it got nowhere, with why.

A tile the bot hasn't seen, beside tiles it has, is taken to stand as high as they do on average: a gap in
what was seen of a mountain is more mountain, not a way through. A tile with nothing known beside it is open
ground, as it is to fair legs.

### The Far View

A player sees more than the blocks near them: the game draws the land out to the edge of what is loaded. For
each tile within 160 blocks, the far view takes the height of the ground at its middle, and keeps it only if a
straight line from the bot's eye to that spot clears the land between, and the spot lies in the direction the
bot faces. A valley behind a ridge stays unknown; the peak behind it doesn't. It is looked at before each
leg and every second of the walk, so the picture builds up as the bot turns and walks on.

That one height a tile is enough to choose which side of a mountain to go round, and it counts for half of
what the same ground seen near by would. It never plans a step: the legs do that, over what the bot has seen
close to.

## What a Crossing Costs

Everything on the map is a price, never a wall. A crossing costs its length in blocks, and then:

| | Cost |
|---|---|
| Walked before | Six tenths of its length, whatever the ground |
| A block up | 1, and 16 for each block beyond that: a face to dig steps into or build up, which by hand takes about as long as walking that far |
| A few blocks down | A quarter each, and 2 for each block beyond three: a fall, or a way down to find |
| Water | 1.5 a block |
| A way someone laid | Six tenths a block, as if walked before: a dirt path, a road of cobblestone or bricks, a bridge of planks or slabs, seen as the top of the ground |
| Lava | 10 a block |
| Seen only from far off | The rise between the two tiles at half price: 1 a block for the first 8, a slope that can be walked, and 16 a block past that |
| Not seen, beside seen tiles | The same, from the height guessed for it |
| A leg failed here | 64 to 240 on top, by why, doubling each time, for 15 minutes; half of that on the other crossings of the tile it led into |
| On the corridor chosen last time | 15% off |

Across two surveyed tiles the cost is that of the cheapest line of columns from the middle of one to the
middle of the other, which may step aside as a walk does. So a gully one block wide through a cliff is a way
through, and a boulder is walked round. A column whose ground wasn't seen is taken to be level with the one
before it.

Because a failed or steep crossing only costs more, there is always a way to plan. When every way round is
dearer than the face, the bot goes at the face.

## The Walk

A goal more than 96 blocks off starts it.

1. The ground round the bot, and the skyline, are written into the map. Setting out, and after a leg that
   failed, the bot first looks round, a look at a time, and the skyline each look shows goes in too: the far
   view sees only the way the bot faces, and a way chosen facing the goal would know the face ahead and
   nothing of the open land to either side of it. Seeing all around, there is nothing to turn for.
2. The way to the goal is worked out from every tile in a box round the trip: outward from the goal, each tile
   gets the cost of its cheapest way there. The corridor is the line of tiles down that slope from where the
   bot stands.
3. The bot walks a leg, steered at the tile two down the corridor. The leg has arrived when the bot is in
   that tile **or in any other from which the way left is no dearer**: a walk that finds the slope easier one
   tile to the left has done as well. Being in a tile means standing on its ground: a spot more than 8
   blocks under where the map has that ground (the middle of what was seen of it) is the bottom of a pit, a
   cave or a ravine, and doesn't count. The leg's search is steered the same way: when it can't finish, the
   bot walks to the spot it found nearest, and a spot under the ground of the tile aimed at is as far off
   as the climb out of it. Down in a [hollow](#down-in-a-hollow) beside the way each block counts for three, so a
   cave mouth that goes in under the tile is not taken for nearer than the slope the bot stands on. Where the map can
   only guess how high that tile stands, the guess steers.
4. The crossings it made are marked walked, and it starts again from 1.

Between legs the bot also asks whether it has come near a way it remembers walking
([world-memory.md](world-memory.md)), and follows that when it has. When the goal is within 48 blocks, the
walk is planned to the goal itself.

The corridor is not used underground, where a line of tiles across the surface means nothing, nor toward a
goal deep in the ground. A bot that finds itself underground on the way has walked into a cave mouth: it goes
back out to the daylight, marks the tile, has its legs go round the place, and carries on.

## Handing the Trip Back

A long walk takes minutes, and a lot can change on the way. A player sent on an errand stops and thinks again
when it does; a bot that walks on regardless arrives in the dark, starving, or not at all. So before each leg
the walk looks for a change, and when it finds one it stops where it is and says why, and the model decides:

| What changed | When |
|---|---|
| Hurt | Health 6 of 20 or under |
| Hungry | Food 6 of 20 or under |
| Night | Night has fallen (from when mobs start to spawn until the sky lightens) with 150 blocks or more to go |
| The way is much longer | What the plan says the rest of the way costs is 1.4 times, and 64 blocks more than, what the first plan of the trip said it would |
| Someone near | Another player within 12 blocks, as the bot perceives them |

What it says, for one: "Stopped the walk with 312 blocks to go: night has fallen. To go on, give the same
command again; or do something about it first." The walk to the goal ends there.

Only a change counts: what was already so when the trip set out (sent off at night, or hungry) was the model's
to weigh when it sent the bot. And a trip is handed back once: sent on again to the same goal, it goes on to
the end.

These are the defaults of `topography_handback` (`LIMITS` in `hand_back.js`), the one list of hand-back limits a long
walk goes by, whether it walks along a corridor or is routed over Cartography's map ([With the Map](#with-the-map)).
Set in `settings.js` or a profile, key by key: `lowHealth`, `lowFood`, `nightStart` and `nightEnd` (ticks of the day,
13000 and 23000), `nightLongTrip`, `rerouteFactor` and `rerouteExtra`, `playerNear`. A number moves a limit, and
`null` or `false` turns that check off; `{ "playerNear": null }` walks on past other players.

## When a Leg Fails

A leg that brought the bot no nearer, by the plan's own reckoning, marks the map:

| What happened | Marked |
|---|---|
| The walk found no way and the bot didn't move | Every crossing out of the bot's tile that the plan would take, at a high price |
| The bot walked and got no nearer | The same crossings, at a lower price |
| The way led underground | The tile it turned back in, from every side |

A leg is stopped when it has stopped getting on: for 40 seconds the bot has come no nearer the tile it is
steered at and has climbed no higher, as when it paces the foot of a face. The seconds a block takes to dig by hand don't
count toward that, nor toward the 15 in a hollow. No leg goes on for more than 2 minutes.

### Down in a Hollow

A leg down in a hollow is stopped sooner. A hollow is ground 5 blocks or more under both where the leg began
and the ground the map holds for the tile the leg is steered at; low ground the way leads down to, a valley
floor, is none. A bot that has been down in one for 15 seconds, and has not got on for as long, has gone down
into a hollow beside its way. So has one whose leg ends there with no way on, or running underground: a hollow's
floor can be under the ground, under an overhang or in a cave mouth. A leg going downhill on its way comes
nearer its aim with every step, and is left alone.

Down there every wall hides ground it has not seen, which a route takes for a way up, so it would walk to one
after another. Instead it climbs out, before anything else:

- **To where it came down from, or to any open ground about as high.** A bot that slid down a face, or was carried
  over a ledge by water, often can't get back up there. A player looks for any place where the open ground can be
  reached again, on the far side as well, and so does the bot: it turns round first, looking level and then up.
- **By every way a player has, the quick ones first.** A climb out swims up a waterfall, which no other walk does: the
  water that pours into a hole is often the way out of it for a player with empty hands. What leads out may be round a
  corner, so with no way up in sight the bot walks to other spots down there, up to five of them ten blocks apart
  (or five, where it knows no farther), and looks from each. None lies more than three blocks under the floor the climb
  began on: a cave that goes on down would lead it from ledge to ledge away from the daylight. Only then does it dig rock by hand, minutes of work ([stuck-recovery.md](stuck-recovery.md)),
  steered up and not toward the goal.
- **For as long as it gets on:** each walk of the climb is given 30 seconds to get higher than it has been or to dig another
  block. One that doesn't is stopped, and the next begins: in a large cave the search for a way up on foot may take all of
  them, and the bot still has its stair to dig. The looks round end after two and a half minutes, and the climb after five.
  The unstuck reflex stands aside while it climbs, as it does for the stuck ladder's rungs: the bot has
  stood at the bottom a while by then, and the reflex would take it for stuck.
- **Until it is out.** As high as it came down from, but still in under the ground, is in the hollow's cave and not out. The hollow is the trip's to remember, not the leg's, also when a reflex interrupts the walk down
  there. No leg sets out from the bottom: one that did would take the bottom for where it began, and the bot would
  walk its rounds down there. Only after three climbs that fell short does the walk go on from where the bot is. A leg that ends in a cave under a tile whose
  ground the map can only guess at counts as down in a hollow as well, not as arrived.

Once it is out, the spots it went through down there are places its routes go round for three minutes, and the
ways on that led into the hollow count as failed, so the next leg keeps to the high ground. Nor does a leg end on
low ground within 48 blocks of where the bot went down: where the map can only guess at a tile's ground, a leg may
elsewhere end at any height, since the guess may be wrong, and there that led straight back down. Not before: they are
the way it came down, and may be the one way up it knows.

The next plan goes round the mark where another way is cheaper, and comes back to it where none is. Six failed
legs in a row end the corridor, and the walk is planned to the goal itself, as a walk with no corridor is.

## Why It Is Fair

The map holds these, and a survival player has each of them:

- where the bot has walked, and what it tried that failed: its own past;
- the ground it saw near by: read from world memory, which records only what was in view;
- the skyline: only land a straight line from its eye reaches, in the direction it faces, and only one height
  for each 16-block tile of it. To see more of it the bot turns its head, as a player would, with every turn
  paced like any other look;
- a guess at the height of a tile it hasn't seen, made from the tiles beside it that it has: its own
  reckoning, from nothing but the three above.

The legs are planned by fair legs like any other walk, over what the bot has seen. The far view is the one
part that reads the loaded world, to tell what is in view; it lives with fair play's perception
(`src/agent/perception/skyline.js`) and hands on nothing that failed the line-of-sight test.

## With Fair Play Off

Corridors don't need fair play. The routing module (`install.js`) gives the bot its fair legs and the corridors
on them in both cases, and asks for the rules of sight in force to know which it is in
(`src/agent/perception/points.js`). With fair play off nobody answers, and the legs get a view that sees every
block the server has sent: they plan over all of it, as the stock pathfinder does, and add what they bring to it
(the look at the way ahead, going round a step that failed, knowing when the bot is underground). The tile map is
the same as under fair play: the ground from world memory (when `world_memory` is on), the skyline, the bot's
trail and what failed. With fair play on, fair play answers with its rules and with what the bot perceives, and
all of this goes over what the bot has seen.

## With the Map

Mindcraft-CE's map service (Cartography, `cartography_enabled`) adds map commands and a terrain block in the
prompt, and can route a far walk: it asks the service for waypoints round the water and cliffs it knows of,
and walks to each in turn (`src/agent/library/route_travel.js`). With the map off, which is the default, none of
that runs, and a far walk is planned on the tile map as above.

With the map on (and `topography_routing` left on), the route goes first for every long walk, not only for the
two commands Mindcraft-CE routes: `map_route.js` answers travel's `MAP_ROUTE` slot (`src/agent/library/points.js`), which
every walk in `skills.js` reaches through `goToGoal`. Each waypoint is walked by `goToGoal` again, so fair legs,
the trail, tool care and stuck recovery all walk it; a long walk inside a route is the one this fork would have
made. Where the map can't help, that walk takes over:

| The route | Then |
|---|---|
| Arrived | Done |
| Not routed: the goal is near, or the service didn't answer, or the route failed | The corridor walk (or stretches) |
| Ended at the edge of the land the map knows | The corridor walk, from where the route left the bot, over land the map has no route for |
| No route from where the bot stands, before it got anywhere | The corridor walk |
| Handed back (hurt, hungry, night, a player near, a much longer way), or stopped on the way | The trip ends where the bot stands, saying why |

A route hands back by the same list of limits as a corridor walk (`topography_handback`, [Handing the Trip
Back](#handing-the-trip-back)): the route is given the whole merged list, so a key set in a profile doesn't drop
the others. It has checks of its own besides: it also hands back when the bot loses 2 health at once, comes to a
known place or settlement, or is spoken to. As with a corridor walk, what was already so when the trip set out
doesn't hand it back. With `stuck_recovery` on, a stuck bot on a route is the recovery ladder's
(`docs/stuck-recovery.md`): the route stands aside while a rung runs, and its time limit on a leg counts only time
with no new block reached.

Under fair play the map knows only what world memory holds (`docs/world-memory.md`, "The Map"), so it never
tells the model of land the bot hasn't seen, and a route ends at the edge of what the bot has seen. The
corridor walk goes on from there, as fair legs walk any unseen land: planning over it as open ground and finding
out by walking.

## Limits

- The map lasts as long as the bot runs. Walked crossings and surveys are built again after a restart, from
  walking and from world memory.
- The far view is one height a tile, read at its middle. A narrow ridge between two middles isn't seen, and a
  tile whose middle is a pond is taken for water.
- A cliff the bot hasn't seen is open ground to the map, as to fair legs. It is found by walking up to it.
- Trees are not ground. A forest is priced as the ground under it.

## Code Layout

| File | What it does |
|---|---|
| `src/agent/corridor/tiles.js` | The tile map: surveys, walked and failed crossings, and what a crossing costs. Never touches the game |
| `src/agent/corridor/field.js` | The plan: the cost to the goal from every tile round the trip, and the corridor down it |
| `src/agent/corridor/leg_goal.js` | The pathfinder goal of a leg: a region of tiles |
| `src/agent/corridor/out_goal.js` | The pathfinder goal of a climb out of a hollow: up, to where the bot came down from or any open ground about as high |
| `src/agent/corridor/walker.js` | The walk: plan, leg, judge, mark, plan again |
| `src/agent/corridor/survey.js` | Reads the ground round the bot from world memory into the map |
| `src/agent/perception/ground.js` | Which block names are ground, water or lava, and which are a way someone laid |
| `src/agent/corridor/hand_back.js` | When the walk stops to hand the trip back, and what it says |
| `src/agent/corridor/install.js` | The module `routing`: the bot's fair legs, the setting, and the answers to travel's slots |
| `src/agent/corridor/map_route.js` | A long walk routed over Cartography's map first, when the map is on |
| `src/agent/perception/skyline.js` | The far view |
| `src/agent/legs/long_walk.js` | What corridors and stretches share: going back out to the daylight, and the record of why a long walk ended |

It is hooked into travel by answering the `LONG_WALK` slot that `src/agent/library/travel_guide.js` asks, and the
map route by answering `MAP_ROUTE` beside it (`src/agent/library/points.js`), each for its own bot. The one edit to a file
of Mindcraft-CE's is the line in `goToGoal` that ends a trip the walk handed back (core hook 41 in
[core-hooks.md](core-hooks.md)).

## Tests

- `tests/corridor/corridor_tiles.test.js`: what crossings cost, what the map makes of a tile seen two ways, and which
  way the corridor goes.
- `tests/corridor/corridor_walker.test.js`: the walk over a drawn land: a wall gone round, a pocket left, the way back
  kept to, a drop not climbed, a cave mouth turned from, a hole not taken for arriving or steered into, a
  hollow climbed out of before anything else, a look round before the first plan and after a failed leg, a trip handed back once when the bot is hurt.
- `tests/corridor/corridor_hand_back.test.js`: the reasons to hand a trip back, and that only a change counts, once.
- `tests/corridor/corridor_map_route.test.js`: when the map route goes, when the corridor walk takes over from it, and
  what it hands back. `tests/route_runtime.test.js` runs `!goToCoordinates` through it on the action runtime.
- `tests/corridor/corridor_survey.test.js`: the survey from world memory, and the ways someone laid.
- `tests/perception/perception_skyline.test.js`: what is in view from far off.
- Live: `tests/live/pit_scenarios.js` puts the bot at the bottom of a real flooded hollow, and it has to be out in the
  time a player with bare hands would need, and stay out for a minute.
- Live: the routing head-to-head takes `--planner=stretches`, `tiles`, `heights` or `far`, and
  `tests/live/fleet.js` passes it on, so two rounds compare two planners on the same routes.
  `tests/live/round_check.js` puts two rounds side by side by more than arrivals and times: the spells a
  trip stood trapped, deaths in a loop, digs, placings, swims and failed legs. Each release keeps its full route
  round's record in `tests/live/route_results/`, a file named after it (`--record`), and `--against=release` compares a round with
  the release the checkout is built on (on the "Release X" commit, the one before X), so the comparison doesn't
  need an old round still in `server_data/`. Once X's tag is on the branch, `--record` refuses to overwrite X's
  record.
