# Building From a Plan

Ask a bot for a hut and it used to place blocks one command at a time, losing count of what it had, forgetting the
roof after a fight, and walling itself in. Now the model writes the building down once, as a few boxes of blocks.
The code works out every block, the order they go in and what is missing, builds it a stretch at a time, and picks it up
where it was after a night, a restart or a creeper.

- [Turning It On or Off](#turning-it-on-or-off)
- [Writing a Plan](#writing-a-plan)
- [Building From a Schematic](#building-from-a-schematic)
- [Saving a Building](#saving-a-building)
- [How It Is Built](#how-it-is-built)
- [What the Model Can Ask](#what-the-model-can-ask)
- [Is It Fair?](#is-it-fair)
- [Known Limits](#known-limits)
- [For Developers](#for-developers)

## Turning It On or Off

It is **on by default**. To turn it off, in `settings.js`:

```javascript
"build_plans": false,
```

It works with fair play on or off, on Java and Bedrock. Without it the model still has `!fillBlocks` for one plain box, and
`!placeHere` and [the building tools](block-state-tools.md) for single blocks.

## Writing a Plan

A plan has a name, a corner in the world, and its parts. This one is a hut with a door to the south:

```
cobblestone 0 0 0 to 4 0 4; oak_planks 0 1 0 to 4 3 4 walls; oak_slab 0 4 0 to 4 4 4;
oak_door[facing=north] 2 1 4; glass 0 2 2; torch 1 1 1
```

- A part is a block, its first corner, `to` and its last corner. One block needs only its own spot.
- The numbers are counted from the plan's corner: x to the east, y up, z to the south.
- `walls` keeps only the four sides of a box. `shell` keeps the four sides, the floor and the ceiling.
- A later part takes the place of an earlier one, so a door or a window goes over the wall. `air` makes an opening, and has
  what stands there dug out.
- A block can say [how it is turned](block-state-tools.md): `oak_slab[type=top]`, `oak_log[axis=x]`. What it doesn't say is
  left as it comes.
- On Bedrock, both editions' names work: `oak_door` is found as Bedrock's `wooden_door`.
- `cobblestone foundation` fills what is open under the lowest layer down to the ground, up to eight blocks deep. On level
  ground it adds nothing.
- Stairs face the way they climb, as in the game: on the north side of a roof they are `facing=south`.
- The corner's `y` is the layer the floor goes in. The ground's own `y` gives a floor level with the ground, and one more a step
  up to the door.
- A torch on a wall is `wall_torch[facing=east]` on Java, and takes a torch. On Bedrock it is a plain `torch`, which goes on
  whatever is beside it.

The answer says how many blocks there are, how large the building is, what it takes, what the bot is short of, how much
stands in the way, how many blocks of the lowest layer hang over open air on a slope, which blocks nothing would hold up,
whether a door leads nowhere because the plan has a block right next to it, whether the stairs of a roof are the wrong way
round, and whether a ladder or a wall torch would hang on a window or on nothing. A plan that can't be read is not written
down, and the answer says what is wrong.

## Building From a Schematic

A schematic is a building somebody saved to a file. Put yours in the `schematics` folder and any bot can build it: ask for "the
medium house from the schematics, door to the east". It needs no restart.

| File | What makes it |
|---|---|
| `.nbt` | The game's own structure block, so no mod is needed. `/give @s structure_block`, set it to Save, and press SAVE. The file is in the world's folder under `generated/minecraft/structure` (`structures` before Minecraft 26) |
| `.schem` | WorldEdit and FastAsyncWorldEdit: `//copy`, then `//schem save <name>` |
| `.litematic` | Litematica |
| `.txt` | A plan's parts as [above](#writing-a-plan), one a line, counted from any corner. Lines that begin with `#` are notes |

The file's name is the schematic's name. One comes with the bot to try it with: `medium_house`, 13 by 11 and 439 blocks.

- `!schematics` lists them with their size, where the front door is and what each takes.
- `!planSchematic` writes a plan of one. It can turn it so that the door is on the side you want, use other materials
  (`oak=spruce, cobblestone=stone_bricks`), and put a foundation under it. From there it is a plan like any other, and
  `!buildPlan` builds it.
- What a player can't place is left out, and the answer says so: water, lava, command blocks. Two slabs in one spot become the full
  block. Grass blocks, farmland and paths become dirt.
- How a fence joins its neighbors, a door's hinge and the like come by themselves, so they may differ from what was saved. What is in a
  chest or on a sign isn't kept.
- Save the building without the land round it, or the bot builds that too.
- At most 48 blocks each way and 4,000 blocks. Files from before Minecraft 1.13 (`.schematic`) have to be saved again with a newer
  WorldEdit.

## Saving a Building

Look at a house and say "save this as lake house". The bot walks round it and through it, looks at all of it, and writes
`schematics/lake_house.schem`. Then you can ask for the same house somewhere else, in other wood if you like, or for this one to be
mended after a creeper. The file is an ordinary `.schem`, so WorldEdit reads it too.

- **Where the building ends** the bot works out by itself: it starts from the block you look at and takes in every block that touches it
  and that somebody must have put there. Land, trees and water are left out, and so is what only leads up to it: a fence, a
  path or a paved yard takes the bot to no other building. When that comes out too large or too small, give it two opposite corners.
- **It goes by what it sees.** It breaks nothing and places nothing, goes in through the door, and goes up the ladder for the
  floor above. What can't be seen from anywhere, as the blocks under a wall, is taken to be like the blocks on both sides of it,
  and what the outer walls stand on in the ground, like the walls' lowest blocks. A wall in a hillside goes on down there. What
  is still unknown is left out. The answer says how many there are of each. When the bot finds no way round the building, it
  says so and saves nothing.
- **To mend it**, `!buildPlan` with the same name puts back what is gone. It goes and looks at the building first, so a crater
  is filled before the wall goes back over it. What you have changed since stays: a spot that holds
  another block now is left, and nothing is dug out. A copy you build under the same name gets a plan of its own, so this one
  stays.
- A save is never written over one of your own files, and over an earlier save only when the bot is told to replace it.
- What is in chests and on signs, pictures and armor stands aren't saved.
- At most 48 blocks each way and 4,000 blocks, as for building.

## How It Is Built

`!buildPlan("hut")` builds up to 150 blocks and says how far it is. The model calls it again until it is finished.

1. What stands where the plan has air is dug out, from the top down, each block from a place where the bot sees a side of it.
   So is the land inside the building, whether or not the plan says that the room is open, and land that hides a spot still to
   be built. A hillside therefore needs no levelling first.
   A torch hides nothing: a floor block with one on it is changed for another, and the torch goes back after: the bot picks it up when it was its last. What is shut in
   on every side, as under a chest, it gets at through a block beside it, which goes back in too.
2. Then the blocks go in a layer at a time from the ground, from the far side of each layer along to the near one. What the bot
   knows it can build off goes first, so a floor grows out from the side that rests on the ground.
   Doors, torches and the like come after the rest of their layer, before the roof hides them. A bed comes before it:
   it is placed from its foot's end, where a wall may go.
3. A block with nothing to build off yet waits for the layer that holds it. Where no layer does, as with eaves that face away
   from their wall, the bot puts a block of dirt or cobblestone under the row to start from, and takes it away after.
4. For each block it works out first where a player could stand to place it: in reach, out of the way, and with a clear view of a
   side to build against. It goes to the nearest such place. When that is over its head it climbs on dirt or cobblestone from its
   bag, and a tower it builds from the inside. Where a tree stands against the building and its leaves hide the spot, it cuts
   away the few that do. It doesn't close the last gap in a roof from under it, where it would be shut in. A block that won't go
   in is tried once more later.
5. What the bot climbed on is taken down again: under a roof before the roof goes on, and the rest at the end. Then what
   failed on the way is tried once more.

Nothing is kept of what was built. Each call looks at what stands there and does the rest, so it mends a hole as it would go
on with a wall. Before it says a building is finished, it walks to two of its corners and looks again at what it has only in
memory, so it finds what a creeper blew out of an outside wall while it was away.

Short of a material it places what it has, and says how many more it needs. What goes right on top of a missing block waits for
it, or a roof would shut the gap in. After six blocks in a row that won't go in it stops and says why.

A wall three blocks high is out of reach from the ground, so the bot needs something to climb on, as a player does: a stack of
dirt or cobblestone. With none in its bag, the answer says so. It climbs only on what it gets back: without a pickaxe that is
dirt, since cobblestone dug by hand is gone. It goes round what it has built rather than through it, and never through the
glass, which doesn't come back either.

## What the Model Can Ask

| Command | What it does |
|---|---|
| `!planBuilding(name, x, y, z, parts)` | Writes a plan down, or writes it anew, and says what it takes |
| `!buildPlan(name)` | Builds on, up to 150 blocks, with what is in the bag |
| `!schematics()` | The saved buildings there are, how large each is and what it takes |
| `!planSchematic(name, schematic, x, y, z, door, materials, foundation)` | Writes a plan of one of them. The last three may be left out |
| `!saveBuilding(name, x, y, z, corner, replace)` | Looks a building over and saves it as a schematic, with a plan to mend it by. The last two may be left out |
| `!buildPlans()` | The plans of this world, how far each is, and what it still takes |

In Brain mode the Brain can ask `!buildPlans` itself before it hands out a job ([brain.md](brain.md)).

## Is It Fair?

Yes. Every block goes in by the same skill as any other: the bot walks there, holds the block, looks at the side it clicks
and has to see it. Only what it has seen counts as standing. It takes nothing from the server that a player isn't shown, and
[good neighbor](good-neighbor.md) keeps it from digging out what other people built. In cheat mode it sets the blocks with
`/fill`, as the building tools do.

## Known Limits

- A plan has at most 4,000 blocks and is at most 48 long, wide and high.
- States that placing can't give are refused: a door's hinge, a double slab.
- Water and lava can't be dug out. Where the plan is open they stay, and the answer says at how many spots.
- A call that is stopped partway leaves what it climbed on standing. The next call for the plan takes it down, unless the bot
  has left the game in between.
- Now and then a few blocks it climbed on are left standing, where it finds no way back to them. The answer says where they are.
- A hole in a wall inside a closed building is seen only once the bot goes in.
- A building that touches another one is saved together with it, unless you give two corners.
- On Bedrock a saved block keeps only what a click decides about it: which way it faces, its half, its axis.
- It doesn't fetch materials. It says what is missing, and getting it is the model's job.

## For Developers

All of it lives in `src/agent/build_plans/`:

| File | What it holds |
|---|---|
| `plan.js` | Reads the parts into blocks, and finds the ones that would float. Pure |
| `order.js` | The order: layers, the far side first, the top first to clear. Pure |
| `build.js` | What stands, what is missing, and the building itself |
| `stand.js` | From where a player could place a block, by the line of sight through what the bot knows. Pure |
| `climb.js` | Getting there, and what the bot climbed on |
| `look_over.js` | The look round before a building is called finished |
| `plan_book.js` | The plans on disk: `bots/<name>/build_plans/<world>/plans.json`, the 30 newest |
| `schematic_file.js` | Reads the blocks out of a `.schem`, `.nbt` or `.litematic`. Pure |
| `schematic.js` | A saved building as a plan: what can be placed, turning it, and its blocks as parts. Pure |
| `schematic_shelf.js` | The `schematics` folder |
| `schematic_writer.js` | Writes blocks as a `.schem`. Pure |
| `extent.js` | Where a building ends, and what its hidden blocks are likely to be. Pure |
| `survey.js` | The walk round a building and through it, to see all of it |
| `commands.js` | The six commands and what they answer |
| `install.js` | Sets the module up |

**Tests.** `tests/build_plans/*.test.js` need no server. `tests/live/building_scenarios.js` builds on a real server of either
edition with fair play on: a hut from floor to roof, a wall short of planks that is finished and then mended, a room cut
into a bank, a floor changed under a torch and a chest, a hut across a slope, a tower, a house from a schematic, a house
looked over, saved and mended, and all of it in cheat mode.
