# The Edition Seam

Minecraft comes in two editions, Java and Bedrock, and they speak different protocols. mineflayer hands
out the same `bot` for both. But fair play, world memory and chest sorting read things that sit below that
`bot`, and those are shaped by the game itself: how block states are numbered, how a chunk lists its
blocks, which packets carry a sound. The edition seam, in `src/agent/edition/`, is the one place those
things are read. This fork's modules ask it a question by name, and it answers the way the game in play
does. So there is one copy of fair play, world memory and chest sorting, and it runs on both editions.

- [What Mindcraft-CE Has of It](#what-mindcraft-ce-has-of-it)
- [How It Works](#how-it-works)
- [The Questions It Answers](#the-questions-it-answers)
- [What Is Not in It](#what-is-not-in-it)
- [Adding a Question](#adding-a-question)

## What Mindcraft-CE Has of It

Mindcraft-CE plays Java Edition only. It has the seam too, with Java's answers and only the questions its
perception and world memory ask. Its skills mostly go through mineflayer's own calls (`bot.blockAt`,
`bot.dig`, the pathfinder), which hide the protocol. This fork adds the other questions, and Bedrock's
answers to all of them.

The features that ask read below mineflayer's calls, for speed and to stay honest:

- **Fair play's sight** asks about every cell a ray crosses. It keeps a yes or no for each block state in
  a table indexed by state number, and it skips whole chunk sections by their palettes.
- **Fair play's hearing** listens to the sound packets the server sends, and its operator check listens
  for the packet that grants operator rights.
- **World memory** keeps blocks by name and their states by named properties, worked out from the state
  numbers, and reads what a chest or a sign holds from its block entity.
- **Chest sorting** moves stacks the way a player does with the mouse.

Each of those is done differently on Bedrock. Java numbers a block's states in one run, and a current
Bedrock server numbers each state with a hash; a Bedrock chunk never sends a section that is all air, and
lists its blocks in layers; Bedrock moves items by request, not by clicks. Without the seam, playing
Bedrock would mean a second copy of each feature, or checks for the edition scattered through all of
them, each a chance to read one game's data the other game's way. The seam keeps the difference to one
file per edition.

The seam and both sets of answers are in the same code, with the features that ask it. Bedrock's answers run on
the library forks `package.json` pins (see [library-forks.md](library-forks.md)).

## How It Works

```js
import { editionOf } from '../edition/index.js';

const edition = editionOf(bot.registry);
const text = edition.signSidesOf(bot.blockAt(position)); // ['Wheat farm\nthis way', '']
```

- **`editionOf(registry)`** gives the answers for the game that game data describes, by its
  `version.type`: `pc` (minecraft-data's name for Java Edition) or `bedrock`. Game data built by hand, as
  in unit tests, has no version and counts as Java. An edition nobody registered is an error, never a
  silent guess: Java's answers on another game's data come out wrong without a sound.
- **`registerEdition(type, answers)`** adds an edition. `java.js` holds Java's answers and is registered
  from the start. `src/agent/bedrock/edition.js` registers Bedrock's when it is imported, before any
  Bedrock bot starts.

## The Questions It Answers

| Question | Asked as | Asked by | Java | Bedrock |
|---|---|---|---|---|
| Which state numbers belong to a block | `stateIdsOf(block)` | Fair play's sight | One run, from the block's first number to its last | The block's own list of states; a hashed number has no order |
| A table with an entry per block state | `stateTable(registry)` | Sight, the block search, perception, world memory | A typed array indexed by state number | A small hash table over typed arrays: hashed numbers are too far apart for an array |
| Which state is at a cell of a chunk | `readStateId(column, pos)` | Perception, the block search, chest sorting | The chunk's own answer | The same, and air for a section the server never sent |
| What a chunk section holds, without reading every cell | `sectionSummary(column, sy, minY)` | The block search, world memory's look-around | Its palette, and whether it is all air | The palette of its first layer, whose entries hold the state number; a section never sent is all air |
| A state's properties by name, and back | `propsOfState(registry, stateId)`, `stateOfProps(registry, name, props)` | World memory | Worked out from the state number, one digit per property | Listed for every state in the game data, under Bedrock's names (`upper_block_bit` for a door's top half) |
| A block's state as a builder names it, and the values one of its properties may take | `builderProps(block)`, `builderValues(registry, name, key)` | Mindcraft-CE's building tools (`inspectBlock` and the others, `placeBlockAt`), and the good-neighbor rules (whether a gate is open) | The block's own properties, and the values the game data lists for each | Bedrock's names and numbers turned into Java's where building is about them (`src/agent/bedrock/builder_props.js`): a stair's `weirdo_direction` 3 is `facing` north and its `upside_down_bit` its `half`, a slab's `minecraft:vertical_half` its `type`, a log's `pillar_axis` its `axis`, a bed's `direction` its `facing` and `head_piece_bit` its `part` (every bed is one block there, `bed`). Which way a block faces is read by its kind: a door, a piston, a trapdoor and a bell are each turned otherwise than a furnace, as the game data's own table has it. What has no sure Java name keeps Bedrock's |
| Every sound the server sends | `onSound(bot, hear)` | Fair play's hearing; with fair play off, the threat reflexes, for an archer's shots | The three sound packets, and the sound inside an explosion packet (1.21.2 and later, which send no sound packet for an explosion), by Java's sound names; and the shots of a ghast, a blaze, a wither and a dragon, which come as world events with no sound packet. A mob with a voice of its own (a moody cow's `entity.cow_moody.ambient`, an angry wolf's, a young pig's) is given under the mob's name, `entity.cow.ambient` | A sound played for a mob, and a hurt or death event, given Java's names; doors, chests and the like, and explosions, given Java's names for them; a lightning bolt's strike, which a Bedrock server plays with the sound of a blast, given Java's name for a bolt's; and a mob's everyday noises, which a Bedrock server never sends: the bot makes them up at the game's own pace, as a player's game does (`everyday_noises.js`) |
| The bot's operator level | `onOperatorLevel(bot, report)` | Fair play's refusal to act as an operator, through `src/agent/told_once/` | An entity status the server sets on the bot | The permission level the server sends with the bot's abilities |
| What a bed says to one it doesn't take | `onBedRefusal(bot, hear)` | `goToBed` (`src/agent/library/lie_down.js`) | The line the server writes over the hotbar ("You may not rest now; there are monsters nearby") | A chat line that only names its sentence, which mineflayer reads as an empty one; the sentence is in the game data |
| How many lie in bed, of how many it takes | `onSleepers(bot, hear)` | Nights (`src/agent/nights/company.js`): who keeps the night from being skipped | "1/3 players sleeping" over the hotbar, as somebody lies down or gets up. Nothing where one is enough | The two numbers, in a packet of their own |
| Where the other half of a double chest is | `otherHalfOf(block)` | World memory, chest sorting | Nothing more to say: Java keeps it in the chest's state | Its block entity names the other half (`pairx`, `pairz`) |
| Whether leaves were placed by hand | `leavesPersist(registry, stateId)` | Good-neighbor rules (`src/agent/neighbor/`): only grown leaves are a tree's canopy, and placed ones are someone's | The `persistent` property of the leaves' state | The `persistent_bit` of the leaves' state |
| What a sign says | `signSidesOf(block)` | World memory | The block reads its own text | The text of each side, from the sign's block entity |
| What a shelf shows | `shelfOf(block)` | World memory, chest storage | Its `facing` and `powered` state, and its block entity's `Items` (slots 0 to 2, as `id` and `count`), which the server sends every player | Its `minecraft:cardinal_direction` and `powered_bit` state, and its block entity's `Items` in tagged values: all three slots in order (`Name`, `Count`, no `Slot`), an empty one with a blank name. Checked live on 1.26.60 |
| Whether a mob is a baby | `isBaby(entity, registry)` | The hunting reflex (`isHuntable`), the idle look-around (`idle_staring`), good-neighbor rules (a young animal is left alone), `useToolOn` (no lamb shorn, no calf milked), a baby piglin left alone | Its `baby` entry, found by name when the game data is given; without it, entry 16, where the animals keep it (a piglin keeps its one later) | The `baby` flag among the mob's named flags |
| Whether a player has tamed an animal | `isTamed(registry, entity)` | Good-neighbor rules (`src/agent/neighbor/`): a tamed animal is someone's | A bit of the animal's own `flags` entry, found by name: one bit for an animal with an owner (a wolf, a cat, a parrot), another for a horse and its kin (a tamed wolf checked live by `neighbor_scenarios.js`) | The `tamed` flag among the mob's named flags (a tamed wolf checked live) |
| Which mobs are on a lead | `leadWatch(bot)`, which answers `held(entity)` | Good-neighbor rules, through `src/agent/told_once/`: a mob on a lead is someone's | The packet that ties a mob to its holder, or lets it off (`attach_entity`), kept by the mob's number until the server stops telling the bot about it (a cow tied to a fence checked live) | The `leashed` flag among the mob's named flags; nothing to listen for. Not checked live: a server console can't put a mob on a lead on Bedrock |
| Who is on the locator bar | `locatorWatch(bot)`, which answers `marks()` | Finding players (`src/agent/locator/`), through `src/agent/told_once/` | `tracked_waypoint`: a block, a chunk or only the way there, by distance, until the server takes the player off the bar | `player_location` and `locator_bar`, by the player's unique id. Both come from a server, and stop for a player who sneaks (checked live) |
| Whether a creeper's fuse is lit | `isFusing(registry, entity)` | The creeper reflex (`src/agent/reflexes/`); Mindcraft-CE's combat plans, its melee fight and its shelter | `swell_dir` above 0, or `is_ignited`, each found by name among the creeper's metadata entries (16 and 18 from 1.21 to 26.3) | The `ignited` flag among the mob's named flags, set as a creeper starts to explode (checked live by `threat_scenarios.js`) |
| Whether a mob is aiming a ranged attack | `isAiming(registry, entity, at)` | The mob reflex (`src/agent/reflexes/`) | Found by name among the mob's metadata entries: a bow or crossbow held up (the aggressive bit of `mob_flags`, which a skeleton shows under a second after it sees its target, checked live by `mob_scenarios.js`), a bow drawn (the hand-active bit of `living_entity_flags`), `is_charging_crossbow` or a loaded crossbow in the hand, a ghast's `is_charging`, a blaze's first `flags` bit. A frostbite (26.4) counts while it holds ice balls, has a target (the same aggressive bit) and is more than 3 blocks from `at`: it throws from there, one every second and a half, and fights by hand nearer (checked live by `mob_scenarios.js`) | The server shows no flag for it (a skeleton drawing at the bot showed none, 1.26.63); a crossbow `charged` or a blaze's `charge_attack` is read if sent. What a player sees is the archer turning to face them: a shooter within 20 degrees of facing the asker's eye, which this question takes as a third argument (checked live by `mob_scenarios.js`). A frostbite throwing does have a flag, for a weapon held up at a target attacked from afar (`facing_target_to_range_attack`), up all the while and down once it fights by hand (watched on 1.26.71) |
| Whether a mob is about to loose a shot | `isDrawing(registry, entity, at)` | The threat reflexes' shield (`src/agent/reflexes/`); Mindcraft-CE's shield fights and its aimer watch on the physics tick (`src/agent/tick_reflexes/reflexes.js`) | A bow drawn, or a drowned's trident drawn back: the hand-active bit of `living_entity_flags`, which a skeleton shows for about a second before each arrow (it holds the bow up, `isAiming`, all the while it has a target). A crossbow once it is loaded (the bolt on it: the item's `charged_projectiles` component, before 1.20.5 its `Charged` tag), not while it is being loaded. A ghast or blaze winding up, as `isAiming` reads them. A frostbite shows nothing before a throw (no entry changes, no arm swung, no sound), so it is about to throw all the while it is aiming | No bow drawn is shown. Watched packet by packet (1.26.63), nothing the server sends about a skeleton changes between its taking the bot as its target and each arrow: no flag (`action`, the one Geyser shows a Java skeleton's draw with, nor `charged`), no `charge_amount`, no event. What a Bedrock player has instead is the beat: a skeleton shoots every 3 s (2 s on hard, as Mojang's behavior files give it), each shot with its `bow` sound. A crossbow is `charged` once it is loaded, and shoots 21 or 22 ticks later (watched on 1.26.71); a blaze's `charge_attack` is read if sent |
| How long a loaded crossbow waits before it shoots, where the shield may stay down for part of it | `loadedWaitMs(kind)` | The threat reflexes' shield (`loaded_crossbow.js`) | A pillager or a piglin: 1 to 1.95 s, a second and up to 19 ticks more (the game's code, and watched live) | None: always about a second, and in the arena a shield that waited for the end of it blocked nothing |
| How near a mob that throws what it holds turns to its hands | `throwBand(entity)` | The fight (`src/agent/reflexes/melee.js`) | A frostbite holding ice balls: by hand from 3 blocks, throwing again from 5, feet to feet in every direction (read in the 26.4 server's code, and fought live). Any other mob: null | The same for a frostbite, from Bedrock's own behavior files. Any other mob: null |
| Whether a mob has picked a target | `isAggressive(registry, entity)` | The mob reflex and the fight (`src/agent/reflexes/`) | The aggressive bit of `mob_flags`, found by name, set while the mob's attack goal runs: about a second after a zombie sees its target (checked live) | The server doesn't say (a zombie biting the bot showed no flag, and its target id came through the adapter garbled), so it goes by the kind of mob: one that always attacks players has come for whoever it sees; a neutral one only when `angry` |
| Whether a mob that leaves a player alone has turned on someone | `isAngered(registry, entity)` | Mindcraft-CE's neutral-mob watch (`src/agent/library/mobs.js`): an angered one is fought, a calm one not struck | The aggressive bit of `mob_flags`, or an enderman's `creepy` entry, each found by name | The `angry` flag among the mob's named flags |
| Whether a sheep has been shorn | `isShorn(registry, entity)` | `useToolOn` (the shears go to a sheep with its wool) | A bit of the sheep's `wool` entry, found by name | The `sheared` flag among the mob's named flags |
| What a sheep's wool looks like | `woolOf(registry, entity)`: a dye's color, `shorn`, or null | `src/agent/library/sheep.js`, for the lists of sheep the bot sees or remembers and for a search for sheep of one color | The low bits of the same `wool` entry, not sent for a white one | The mob's `color` entry. Both checked live by `skills_scenarios.js`: the wool that comes off is the color that was read |
| A mob's health | `healthOf(registry, entity)` | Mindcraft-CE's fights: a mob at 0 is dead, though the server keeps it a second longer | Its `health` entry, found by name | Not read: Bedrock sends health as an attribute, not in the metadata (null) |
| How far water or lava has run | `liquidLevel(block)` | Mindcraft-CE's bucket (a source to fill from) and its way out of shallow water | `level`: 0 where it springs, 1 to 7 spreading, 8 and more falling | `liquid_depth`, counted the same way, under either of the two names a liquid has |
| The bot's own air | `airOf(bot)` | Mindcraft-CE's `ownAir`, which `bot.oxygenLevel` is then read through | The bot's own `air_supply` entry, found by name, since mineflayer takes any entity's air for the bot's | null: the Bedrock adapter's own `oxygenLevel` reads the bot's own already, and is left as it is |
| How frozen the bot is | `frostOf(bot)`, which answers `read()`: 0 (none) to 1 (frozen through) | The freezing reflex (`src/agent/reflexes/frost.js`) | The bot's own `ticks_frozen` entry, found by name, over the 140 ticks it takes to freeze through: the frost a player sees creep over the screen, in powder snow or under the Freezing effect (checked live on 26.4) | The `freezing_effect_strength` the server sends about the player, already 0 to 1. It climbs and thaws at Java's pace, in powder snow and under the Freezing effect, and not at all with leather on (watched on 1.26.71) |
| Which way a hit came from | `onHurt(bot, felt)` | The mob reflex | `hurt_animation`, sent to the player hurt alone: the hit's angle in degrees from the facing the server has for the player (the game's angle 0 is east, 90 south), which is the facing the bot last sent or a teleport last set, not always the one mineflayer shows (checked live) | An entity event on the bot, with a push away from the hit in the same moment (`set_entity_motion`): the side is the other way from the push (checked live) |
| Whether a mob is a villager, and its age, job and level | `villagerOf(entity, registry)` | `!entities`, and the commands that show and make trades | Named `villager`; its job and level are one entry of its metadata (18 up to 1.21, 19 from 26.1), found by its shape. The server sends that entry only for a villager that differs from a new one, so a villager with none has no job and is a novice | Named `villager_v2`; its job is its `variant`, its level its `trade_tier` |
| A block's name as Java calls it | `javaNameOf(registry, name)` | Mindcraft's checks against its lists of blocks (`placeBlock`, `breakBlockAt`, `digDown`, `useToolOnBlock`, the self-preservation reflex) | Its own name | The game data's table from Bedrock's blocks to Java's: `flowing_water` is `water`, `snow_layer` is `snow`, Bedrock's `snow` is `snow_block`, `golden_rail` is `powered_rail`. A name the table doesn't have is kept |
| The block a name stands for, by the game's own name or Java's | `blockNamed(registry, name)` | Placing and filling (`placeBlock`, `fillBlocks`, `placeBlockAt`) and building plans, through `blockToPlace` in `src/utils/mcdata.js`, which adds the item that places it; and every block or item named in a tool call, through `nameInPlay` there | The name itself, when it is a block | The same table the other way round: `oak_door` is `wooden_door`, `magma_block` is `magma`, `repeater` is `unpowered_repeater`, and every bed is `bed`. A name both games have for different blocks (`snow`) is Bedrock's |
| Which Java block state a state is drawn as | `drawnState(registry, stateId)` | The browser view (`src/agent/browser_view/`), which draws with Java's block models | Itself: its name and every property. Before 1.13, whose game data lists no properties, they are asked of prismarine-block | `src/agent/bedrock/drawn_state.js`: the game data's table from Bedrock's states to Java's, properties included. What 1.26.70's states say that the table is too old for (a stair's `minecraft:corner`, what a fence or pane joins, `minecraft:connection_*`) is read from the state. A block newer than the table is read as the table has its kind (a calcite wall as a cobblestone wall), a state it leaves out as the nearest it has of the block, and a block with no kind there keeps its name |
| How light a cell is | `lightAt(bot, pos)` | Fair legs: dark ground costs more to walk on, and a bot with no daylight near it is underground. | The block and sky light the server sent with the chunk (`getBlockLight`, `getSkyLight`), 0 to 15; null outside the loaded world. A section the server sent no sky light for takes the light of the nearest section sent over it, or the open sky's 15, as the game's client reads it: the library reads it as 0 | A Bedrock server sends no light: the game works it out on the player's device. `sky` is worked out here the same way: 15 under the open sky, less what each block over the cell takes (the game data's `filterLight`), then spread sideways, up and down, a block dimmer each step, so the ground under a ledge is lit as on Java; 0 outside the overworld. Kept by chunk, and worked out again when a block that takes light changes within the light's reach. `block` is null: fair legs judge it from the lamps the bot saw |
| Whether water is still: a source, not running or falling | `stillWater(block)` | Fair legs: a long drop only into a still pool | Named `water`; `level` 0 for a source, 1 to 7 running, 8 or more falling | Named `water`, running or not; `liquid_depth`, counted as Java's `level` |
| Whether water is falling: a waterfall | `fallingWater(block)` | Fair legs: no swimming down a waterfall over a drop | `level` 8 or more | `liquid_depth` 8 or more |
| Whether a block falls when nothing holds it up | `fallsUnheld(block)` | Fair legs: the pathfinder won't dig under a block that would fall into the hole | Sand and red sand, gravel, their suspicious kinds, concrete powder, anvils and the dragon egg | The same, under Bedrock's names, and a snow layer, which falls on Bedrock as sand does (checked live on 1.26.63: dig under one and it drops into the dug cell) |
| Whether a block hurts a player, and how | `hurtsAt(block)` | Fair legs: a route goes round a block that would hurt the bot, and breaks a berry bush or wither rose in its way | `'touch'` for a sweet berry bush past a sprout (`age` above 0) and a wither rose, `'stand'` for a magma block and a lit campfire of either kind, `false` for the rest. Fire, lava and cactus are left out, since the pathfinder already keeps out of them | The same, under Bedrock's names and states: the bush's `growth`, `magma`, and a campfire that isn't `extinguished` |
| Whether a block that can burn or shine is out | `isOut(block)` | Fair legs: a lamp that is out lights no ground; and `hurtsAt`, for a campfire | Its `lit` is false: a campfire, a candle, a redstone lamp | A campfire that is `extinguished`, a candle that isn't `lit`. A lamp or a furnace that is out is a block of its own |
| Whether a spike hangs from a ceiling | `hangs(block)` | The icicle rules: only a hanging icicle breaks off and falls when it is lit (`src/agent/library/icicle_falls.js`) | The block's `vertical_direction` is `down`, for an icicle, pointed dripstone and a sulfur spike alike | The block's `hanging` is 1 |
| Whether a hanging icicle's piece holds to the roof whatever the light | `holdsToRoof(block)`: true, false, or null where the game goes by what is over the piece | The icicle rules, as the row before | Null: the piece with no icicle over it holds (read in the 26.4 server's code) | The block's `attached_bit`, which a piece set against the roof by hand or by the world has (watched on 1.26.71: with it a lit root and a lit single icicle stay up, without it they fall) |
| What the game turns otherwise than Java when it is placed | `turning()` | Placing a block a given way (`src/agent/library/turned_blocks.js`) | Nothing | A barrel, a piston, an observer and the like go by where the player is, not by their look: up or down only within a block and a half to each side, with the eye two blocks over the spot's floor, or under it. A trapdoor faces the player on a wall too. A fence gate faces back at the player |
| Whether the server moves the player itself | `serverMovesPlayer()` | Fair play's hold at an edge (`src/agent/fairplay/holds.js`): when a slide is over. Mindcraft-CE's hazard reflexes (`src/agent/tick_reflexes/reflexes.js`): whether a bot is turned from lava by its speed or by its keys, and whether a stop takes its speed from it | No: it takes the client's word for where the player is | Yes: it steps the player from each tick's keys, and corrects the bot |
| How far a survival player reaches | `survivalReach()` | Fair play's reach guard, `placeBlock` and using an item on a spot, and the threat reflexes (a melee hit, the way to air) | 4.5 blocks to a block, 3 to a mob | 5 to a block (a keyboard, mouse or controller player's), 3 to a mob |
| Whom a full blow hurts beside the mob it hits | `sweepOf(itemName)` | Good neighbor, which strikes from a hop when someone it leaves alone stands there | Everyone within a block of the mob's box to the sides and a quarter up or down, and within 3 blocks of the player, for a sword swung at full strength, on the ground, not sprinting. Nobody for any other item | Nobody: a sword has no arc. A wolf beside the mob came through ten fights in ten unhurt |
| What a melee hit with an item does | `meleeOf(itemName)` | The threat reflexes' choice of weapon and the fight | The item's attack damage, and a recharge of a second over its attack speed: every swing, and every change of the item in hand, empties an attack meter that a swing must wait out to hit at full strength (a sword every 0.625 s, an iron axe every 1.1 s). The game's values per kind of item, since game data doesn't carry them | No attack meter: every swing does full damage. Swords hit harder than on Java, axes softer. A mob hurt can't be hurt again for half a second, which is the recharge given for every item |
| How often an archer shoots, when that is the only way to know a shot is coming | `shotBeatMs(kind, difficulty)` | The threat reflexes' shield (`shot_beat.js`) | Never: the bow drawn is there to see (`isDrawing`) | On a fixed beat, as Mojang's behavior files give it: a skeleton or a stray every 3 s (2 s on hard), a bogged or a parched every 3.5 s (2.5 s). Each shot plays the `bow` sound, which `onSound` gives as Java's `entity.skeleton.shoot`. Checked live: a skeleton's first shot 3.1 s after it took its target, the rest 3.05 s apart |
| Raising the shield in the off-hand | `raiseShield(bot, up)` | The threat reflexes' shield | Using the off-hand (`activateItem(true)`), and letting go to lower it. While it is up the game slows a player to a fifth of a walk, with no sprint and no swing, and it blocks from a quarter of a second after it goes up; mineflayer's physics doesn't slow the bot, so the shield stays up only while the bot stands still | Sneaking, and standing up to lower it: how a Bedrock player raises a shield on every kind of controls. It is up only while the sneak key is held, so whatever stops the bot behind it must let go of the walking keys alone. Checked live by `threat_scenarios.js`: a shield in the off-hand (the adapter puts it there) held up this way stopped a creeper's blast |
| Taking the bot out of the world before its process ends | `leave(bot)` | The agent's exit (`src/agent/agent.js`) | Nothing to do: the connection closes with the process, and the server sees it at once | What waits to be sent goes out first (the goodbye in chat), then `bot.quit()`, and a moment for it to arrive. A connection whose process is gone only falls silent, and the server keeps the player some 15 s more, turning the same name away meanwhile; told, it lets the player go within a tick (timed on 1.26.71) |
| Marking a draw put down as no longer in use | `endItemUse(bot)` | The good-neighbor rule's guard on the bow, once it has put down a draw that would meet a player (the hotbar turned to another slot and back) | mineflayer's `usingHeldItem`, a plain flag, set to false | The pinned library reads `usingHeldItem` from a flag of its own, through a getter that can't be set, and clears it only on a release or a use completed. So its flag is cleared. Checked live by `combat_scenarios.js`: before, setting the getter threw, the fight gave up after one held shot, and the next release went through unguarded |
| Which crafting recipes take an item | `recipesTaking(bot, itemName)` | What the model is told an item is good for (`src/agent/library/item_uses.js`) | The game data's recipes, one for each kind of plank | The recipes the server sent when the bot joined (`bot.craftingRecipes`), where a kind of thing can be a tag |
| Moving a stack in an open chest | `moveStack(bot, window, from, to)` | Chest sorting | Clicks on a cursor, as a player makes them | One item stack request, which the server grants or refuses |
| Clicking one slot of a shelf | `clickShelfSlot(bot, block, slot)` | Fetching from shelves (`shelf_hands.js`) | `activateBlock` with the point on the front face: the game picks the slot from which third of the face the click lands in (`shelfClickAt`), checked live | The adapter's click with a point (`_genericPlace` with `delta`, and no item-use start and end), since its `activateBlock` always clicks the middle of a face |
| Moving part of a stack in the bot's own bag | `moveInBag(bot, from, to, count)` | Fetching from shelves: splitting off the part wanted | Picked up and put down with left clicks, or one at a time with right clicks for part of it | One item stack request with the count. Between the hotbar and the main inventory the inventory screen is opened for it |
| Whether a block is a furnace, and whether it is lit | `furnaceOf(block)` | Smelting (`src/agent/smelting/`): finding a furnace, and seeing it go out | `furnace`, `blast_furnace` or `smoker`, lit by the `lit` property | A burning furnace is a block of its own: `lit_furnace`, `lit_blast_furnace`, `lit_smoker` |
| Which furnace blocks the bot can smelt in | `usableFurnaceKinds()` | Smelting: which of a furnace, a blast furnace and a smoker to use | All three: they open the same furnace window | All three: a blast furnace and a smoker open windows of their own kind, with their own name for the input slot, and the pinned library gives them the same calls as a furnace's |
| What can be eaten, and how filling each is | `foodsOf(registry)` | Farming (the food the bot keeps from a harvest), the meals the skills and the threat reflexes eat to heal, and chest sorting (what is food) | The game data's food table (`foodsByName`), without the buckets with a fish in them that it lists since 1.21.11 (`src/agent/edition/foods.js`) | The game data has none (`foodsByName` is empty), so Java's table, narrowed to the items the server has: a food is worth the same and named alike in both editions. Bedrock's own eating (`src/agent/bedrock/eating.js`) reads it the same way |
| What a bot with a full stomach can eat or drink all the same | `hadWhenFull()` | `consume`, which says that the bot is full before it tries | Potions, milk and the two golden apples: mineflayer's own list, and it refuses the rest | All that the game lets a player have: honey, suspicious stew, an ominous bottle and chorus fruit as well |
| The name of every item somebody can have in their bag | `itemNames(registry)` | [Shared projects](shared-projects.md), to tell a name that is no item | The names of the game data's items, but the air of an empty slot | The data also has names no bag ever holds, such as `wool` for all wools and `carrots` for the crop where it stands, and marks none of them. `src/agent/bedrock/item_names.js` lists those |
| What a cauldron holds, and whether it is full | `cauldronOf(block)` | Smelting: a full lava cauldron is a lava farm, fuel to scoop with a bucket | A block for each liquid (`water_cauldron`, `lava_cauldron`, `powder_snow_cauldron`, empty `cauldron`); `level` 1-3 for water and powder snow; lava is always full | One block, `cauldron`: `cauldron_liquid` (water, lava, powder_snow) and `fill_level` 0-6; full is 6 |
| How full a composter is | `composterOf(block)` | Farming: filling a composter and taking its bone meal (`!compost`) | `level`, 0 to 8; ready to give bone meal at 8 | `composter_fill_level`, counted the same |

Each answer is a few lines and decides nothing: it says how the game keeps something, and the feature that
asked decides what to do with it. `java.js` and `src/agent/bedrock/edition.js` explain each one where it
is written.

## What Is Not in It

- **What mineflayer already answers the same way on both editions:** a block's name at a spot, where the
  bot is, digging, walking with the pathfinder. Code that only uses these needs nothing from the seam.
- **The shape of the bot itself.** Mineflayer's Bedrock adapter hands back some
  things in another shape than mineflayer does on Java: an opened chest, a recipe, a click on a block, how
  often the bot reports moving. `src/agent/bedrock/java_shapes.js` puts Java's shape back on the bot once,
  so Mindcraft's skills run unchanged. The seam answers questions this fork's modules ask about the game;
  `java_shapes.js` evens out the `bot` that everything uses.
- **Block names, as the bot sees them.** `bot.blockAt` and world memory keep the names the game in play
  uses. Where world memory needs to know what a block is (a chest, a door, a crop), `kinds.js` judges by
  Java's names, which it asks of `src/agent/edition/java_names.js`: a Bedrock bot hands that file a table from
  Bedrock's names to Java's (`src/agent/bedrock/names.js`). Mindcraft's own lists of blocks, also in Java's names, ask
  `javaNameOf` above, which reads the same table.

## Adding a Question

**When new code needs the seam:** whenever it reads something the game shapes rather than mineflayer, such
as:

- state numbers or their ranges (`minStateId`, `maxStateId`, arithmetic on a state number)
- the inside of a chunk section (`palette`, `solidBlockCount`, `sections`)
- packets (`bot._client`)
- entries of an entity's metadata
- fields of a block entity
- how a window's slots are clicked

If mineflayer's own calls answer it the same way on both editions, the seam isn't needed.

**How to add one:**

1. **Add the question to `src/agent/edition/java.js`,** with a comment that says what it answers
   and how Java does it. Name it for the question, not for Java's way of answering it: `otherHalfOf`, not
   `pairFromChestType`. Java's own shapes move between versions too (a villager's job went from metadata
   entry 18 to 19 in 26.1), so read by a name or a shape where one exists, not by a fixed place.
2. **Test it** in `tests/edition/edition.test.js`, and against a real server where it reads what the server sends
   (`tests/live/villager_scenarios.js` does that for `villagerOf`).
3. **Ask it through `editionOf(...)`.** A feature never imports `java.js` itself, or Bedrock's answers would
   never be asked.
4. **A call from a file inherited from Mindcraft-CE is a core hook,** listed in
   [`core-hooks.md`](core-hooks.md) like any other (`isHuntable` asks `isBaby` that way).
5. **Add a row to the table above.**
6. **Answer it for Bedrock too,** in `src/agent/bedrock/edition.js`, with a test, before the pull request.
   A test fails while any question has no Bedrock answer (`tests/bedrock/bedrock_edition.test.js`, "Bedrock answers
   every question the edition seam asks"), because an unanswered question would stop whatever asks it on
   a Bedrock bot.

A feature built for Java alone gets its Bedrock side the same way. The seam is what keeps
that small: a feature that asks its questions here works on Bedrock with only the Bedrock answers to
write.
