# Good-Neighbor Rules

A bot that shares a world with people should treat their things the way a decent player does. Three of these
rules are built: **the bot doesn't break what other players built, nor what it built itself to stay,**
**it doesn't attack other players, nor animals that are plainly someone's,** and **on its own idea it doesn't
take from or fill other players' chests.** And it **shuts a gate, door or trapdoor it opened behind it.** They are enforced in code, under every skill, so a message in chat
can't talk the model out of them.

- [What Is Protected](#what-is-protected)
- [Protected Areas](#protected-areas)
- [The Bot's Own Blocks](#the-bots-own-blocks)
- [Trees](#trees)
- [Players and Animals](#players-and-animals)
- [Gates and Doors](#gates-and-doors)
- [Lava, Fire and TNT](#lava-fire-and-tnt)
- [Chests](#chests)
- [Where It Is Enforced](#where-it-is-enforced)
- [Is It Fair?](#is-it-fair)
- [Settings](#settings)
- [Known Limits](#known-limits)
- [For Developers](#for-developers)

## What Is Protected

A block is someone's unless something says it is free to break. In this order:

| Block | May the bot break it? |
|---|---|
| One a player let it break ([below](#letting-the-bot-break-a-block)) | Yes, once (one built for a player: only by that player) |
| One the bot placed only to get somewhere: a pillar, a bridge, a step ([below](#the-bots-own-blocks)) | Yes |
| One the bot built to stay: a wall, a floor, a chest | In the action that placed it, while it runs. After that only by an order for that very block, and only when it built it on its own idea ([below](#the-bots-own-blocks)). A bot shut in by its own build takes down what it must ([stuck recovery](stuck-recovery.md#taking-down-its-own-blocks)) |
| Inside a protected area, from the settings or marked by a player ([below](#protected-areas)) | No, whatever it is |
| One the bot saw turn up where there had been empty space, or in place of another block, with nobody but a person to have put it there ([world memory](world-memory.md#who-changed-a-cell)) | No, even dirt or stone |
| A log | Only as part of a natural tree ([below](#trees)) |
| Leaves | Yes when grown, no when placed by hand |
| Natural ground: stone, dirt, sand, gravel, ores, snow, wild plants, the Nether's and the End's own blocks | Yes |
| A crop, with [farming](farming.md#with-good-neighbor-rules) on: of a field being tended, or one the bot may always tend, or asked for by the field's owner | Yes |
| Anything else: planks, glass, cobblestone, bricks, wool, rails, torches, crops, doors, chests | No: someone made it |

A bot that others' blocks hold in on every side, with no other way out, breaks as few of them as get it out and says which
([stuck recovery](stuck-recovery.md#held-in-by-others-blocks)). `break_out: false` keeps it to other bots' blocks. To hold a
bot in all the same, make the place a protected area.

It goes the safe way round on purpose. A list of what players build with would never be finished, and a
block missing from it would be fair game; a block missing from the list of natural ground is only protected.

When a route would have to break a protected block, the bot goes round, or the walk fails. When a command or
model-written code tries to dig one, the bot is refused with a message that says why:

> Breaking oak_planks at 12, 64, -3 refused: oak_planks isn't natural ground, so someone made it. Leave
> other players' builds alone: ask them (a player can let you break it by typing !allowBreak 12, 64, -3), or
> go another way.

> Breaking oak_log at 4, 65, 9 refused: I built it for Steve. It is Steve's: leave it standing, or ask them
> (they can let you break it by typing !allowBreak 4, 65, 9), or go another way.

`!collectBlocks` passes protected blocks over and takes the ones it may. When every one it knows of is
protected, it says the same of the nearest, in place of "none found": a model told there is no crafting table,
of the one it set down a moment ago, goes looking for one.

## Letting the Bot Break a Block

A player lets the bot break protected blocks by typing it in chat:

```
!allowBreak 12 64 -3                  the block at 12, 64, -3
!allowBreak 10 64 -3 12 65 -3         every block in the box between two corners, at most 64
!allowBreak 0 64 0 15 75 12           a bigger box, at most 32 a side: only what the bot built for you in it
```

The bot answers ("Okay, Steve: I may break the block at 12, 64, -3, once each, in the next 10 minutes.") and
may then break those blocks, whatever protects them, a protected area included. A grant is narrow on purpose:

- **Exact blocks.** Never "anything round here".
- **Once each.** Breaking a block uses its grant up; if someone puts a block back there, it is protected again.
- **The owner's own say.** A block the bot built for a player can only be let go by that player.
- **A whole build of yours in one go.** A box over 64 blocks, up to 32 a side, is how a player has the bot take
  down something it built for them: it lets go only of the blocks the bot built for that player, and everything
  else in the box (another player's blocks, the bot's own builds, natural ground) stays as the other rules say.
  It needs world memory, which keeps whom each block was built for; without it, the bot turns a big box down.
- **Ten minutes.** A grant not used by then lapses. It holds when the bot's settings change meanwhile, and not over a restart.
- **Each player's own.** Two players granting the same block each hold their own grant; neither takes the
  other's place. A player holds at most 256 blocks of small boxes and 4 big boxes at once; past that, their
  oldest grants lapse first.
- **From a player only.** The grant is read from the player's own chat message, before any model sees it.
  It is not a command the model has, so the model can't let the bot break someone's build on its own say-so,
  whatever a player asks it, and neither can another bot.
- **From the MindServer page too.** Whoever runs the bot can type it to the bot there. Under the page's own name,
  `ADMIN`, it lets go of any protected block but those the bot built for a player. For those, and for a big box, put
  your name in the game in the username box at the top of the page first.

## Protected Areas

A protected area is a place where the bot breaks nothing, natural ground included: a garden, a lawn, the
hill a house stands on. Whoever runs the bot lists them in the [settings](#settings). A player in the game
marks one by typing in chat:

```
!protectArea Garden 12                    a circle of 12 blocks round where the bot stands, at every height
!protectArea Garden 100 -20 16            a circle of 16 blocks round x 100, z -20
!protectArea Base 0 60 0 40 90 40         a box between two corners
!protectArea "Plot 1" 12                  a name that ends in a number goes in quotes
!unprotectArea Garden                     takes it away
!protectedAreas                           lists them
```

The bot answers ("Okay, Steve: "Garden" is protected, 12 blocks round 100, -20 (where I stand). I break
nothing there, and walk round it when the way round is short.").

- **Kept per world.** The areas are written down under the bot's folder (`bots/<name>/neighbor/`), one list
  for each world and dimension, so they hold after a restart. A world holds up to 32, each at most 256 blocks
  in radius or 512 a side.
- **Changed only by who marked it.** Saying `!protectArea` again under the same name moves the area. Only the
  player who marked an area can move it or take it away, so one player can't open another's garden to the
  bot. Areas from the settings are not changed from the chat.
- **From a player only.** Like a grant, these are read from the player's own chat message before any model
  sees it. The model has no such command, so it can neither mark an area nor take one away, and neither can
  another bot. On the MindServer page they take a name in the username box, since an area belongs to who marked it.
- **Walked round.** Every route the bot plans pays a small price to step into a protected area, so it goes
  round a garden when the way round is short (some 16 blocks longer at most) and still crosses it when there
  is no other way, or when where it is going lies inside. Nothing is walled off.
- **A grant still opens a block.** `!allowBreak` lets the bot break exact blocks inside an area, as anywhere.

## The Bot's Own Blocks

The bot places blocks for two reasons, and treats them in two ways:

- **To get somewhere** (temporary): the pathfinder's pillars, bridges and steps. The bot may take these down
  again, so it can climb back down a pillar it built. So may what a module says beforehand it will take down again:
  the blocks a [shelter for the night](nights-and-deaths.md#shelter) is closed with, and a bed put down for one sleep.
- **To stay** (kept): every block an action places (a command, model-written code), wherever it goes. A house,
  a wall, a floor, a chest, a torch, a tower. A tower a player asks for goes up just as a pillar to look round
  does, a block under the bot's feet at each jump, so code pillaring up builds kept blocks too. It leaves these
  standing like anyone's build: `!collectBlocks oak_log` takes a tree, not its cabin, and a walk goes round
  its wall. The action that placed a kept block may still rework it while it runs: a build fixes a misplaced
  block, crafting picks its crafting table back up, and a walk the action sends the bot on may dig through
  what it built (out of a hut it built round itself). One an action left behind when it stopped stays.

**One block of its own, named.** `!breakBlockAt x y z` takes down a block the bot built on its own idea: a wall put in the
wrong place, its own bed. It goes one block at a time and only for the block that was named. Nothing else does it:
not collecting, not code the model wrote, and no walk, so the bot never digs its way through its own house. One it built for
a player stays theirs, and a protected area stays closed. A refusal anywhere else names the command:

> Breaking white_bed at 42, 69, 61 refused: I built it to keep. You built it yourself: to take down that one block, use
> !breakBlockAt. Otherwise leave it standing, or go another way.

What a block is made of doesn't decide, and neither does the model: why it was placed does, and that shows in
how. The pathfinder places only to move the bot, and does it from its own loop, outside every action. Outside
every action, a block right under the bot is holding it up, and is temporary too. Everything else is kept, unless it was said to be for a while; a
wrong guess that way leaves a block standing, never a build broken.

**Whose a kept block is.** With [world memory](world-memory.md#who-changed-a-cell) on, a block built by an
action a player asked for is that player's: a house built because Steve asked is Steve's, and only Steve can
let the bot break it. Who asked is taken as the action starts, so another player chatting while it runs
doesn't change whose it is. Only a plain answer counts: an action started with two players in the picture, or
with the bot prompting itself beside a player, builds the bot's own, as does one started on its own idea or by
a mode. Any player can let the bot's own go, and so can an order of the bot's own that names the block.

## Trees

Logs are what a player both gathers from the wild and builds with as they are, so a log is free to break only
as part of a tree. A player tells the two apart at a glance, and the bot does the same from what it knows of
the cells around the log: the logs of its kind joined to it must touch only what a world puts beside a trunk
(air, water, leaves, the ground, vines, cocoa, a bee nest), and touch grown leaves above the lowest log in a
few places. A cabin's logs touch planks, glass, a door or a torch; a pillar of logs has no canopy.

There is no test of the ground under the trunk, so a tree the bot has started felling is still a tree. A tree
once recognized stays one for the session, log by log, so the bot can finish it after its leaves have started
to fall. From the foot of a tree, through a player's screen, the canopy is out of sight; so a bare trunk no
wider than a tree's (2 by 2) whose top the bot hasn't seen is taken for a tree, as a player at its foot would
take it, until the bot sees its top bare. A bare log right beside a spot where a log of a recognized tree stood is what is
left of that tree.

## Players and Animals

The bot never attacks another player. And it leaves alone a mob that is plainly someone's, going by what a
player sees of it:

| The mob | May the bot attack it? |
|---|---|
| Another player | No, whoever asks and whatever they did |
| A mob with a name tag | No: someone named it. This holds for a hostile mob too (a named zombie in someone's farm): the bot doesn't fight it, and backs away when it comes |
| A tamed one: a wolf, a cat, a parrot, a horse, a llama | No: it is someone's pet. A hostile mob too |
| One on a lead | No: someone tied it there. A hostile mob too |
| An animal that is fenced in ([below](#fenced-in)) | Only one a player let it hunt ([below](#letting-the-bot-hunt-in-a-pen)) |
| A young animal | No: it is left to grow |
| Any other mob: a cow on a hillside, a zombie, a skeleton | Yes |

The last two rows of "no" are for animals, which leave a player alone: a zombie shut in a pit, or a baby zombie,
is fought like any other. Hostile here is what a mob is (a zombie, a skeleton), or a neutral mob showing its
anger: a llama or a goat the bot has struck is not made an enemy by that, so a fenced-in one it hunts on a
player's leave uses that leave up.

Asked to attack a kind of mob, the bot takes the nearest one it may: the wild cow, not the calf beside it.
Its hunting passes over the ones that are someone's, and its self-defense backs away from a hostile mob that is.
When every one in sight is someone's, or a hit is tried some other way, it is refused with the reason:

> Attacking the cow at 12, 64, -3 refused: it is fenced in, so it is someone's. Find one in the wild, or ask
> its owner: a player can let you hunt by typing !allowHunt cow.

### Beside What It Fights

On Java a sword swung at full strength from the ground also hurts whoever stands beside the mob it hits. A game says so by
the arc it draws, and everyone near is in it: a pet, a villager, an iron golem, another player. So before a full blow with a
sword the bot looks at who stands there. With one it leaves alone in the arc, or anyone that isn't its enemy (a villager, a
golem, an animal, a neutral mob at peace), it strikes from a small hop: a blow struck off the ground has no arc and does the
same harm to the mob. About to come down from a jump or a knock back, it lands and hops first, since the server has it on
the ground a moment early. Nobody is looked for behind what the bot can't see, and where there is no room to hop it strikes
all the same: a bot doesn't stand and be killed to spare a wolf. Bedrock's swords have no arc, so there nothing changes.

### Fenced In

An animal is fenced in when it can't walk out of where it stands and something built is what holds it there.
The bot works it out from the blocks it knows round the animal, walking outward the way the animal could:
on the level, up a step of one block, down a drop, across water. A fence, a wall or a gate stops it, being a
block and a half high; so do built blocks stacked two high (a barn's walls). The place is a pen when that
walk stays small, at most 256 cells and 16 blocks from the animal. So:

- a cow behind a fence, with or without a gate in it, is fenced in; with a gap in the fence it is not;
- a hollow of natural ground the animal can't climb out of is no pen: nobody put it there;
- a paddock bigger than that is open country;
- ground the bot hasn't seen neither lets the animal out nor holds it in. The walk weighs it against what is
  built round the edge: a pen whose far side is out of sight is still a pen, but a wild cow beside a house wall,
  with the rest of what is round it unseen, is not. A pen seen from too far to tell is checked again as the
  bot comes nearer, and before the hit.

### Letting the Bot Hunt in a Pen

A player lets the bot take animals from a pen by typing it in chat:

```
!allowHunt cow            one fenced-in cow
!allowHunt chicken 4      four fenced-in chickens, at most 16 at a time
```

The bot answers ("Okay, Steve: I may hunt 4 fenced-in chickens in the next 10 minutes. Named, tamed, tied and
young ones I still leave alone.") and may then take that many. Leave is narrow, as a grant to break a block is:

- **A kind and a number.** Never "whatever is in there". Each animal the bot starts on counts once. The kind
  is one the game has, said as a player would (`cows`, `polar bears`, `3 of my chickens`); a kind it hasn't
  got is said back rather than taken.
- **Only what the fence protects.** An animal with a name tag, a tamed one, one on a lead and a young one stay
  as they are, and so does every player.
- **Ten minutes.** Leave not used by then lapses. It holds through a change of settings too.
- **From a player only.** It is read from the player's own chat message, before any model sees it, and is not
  a command the model has.

## Gates and Doors

A bot that walks into a pen and leaves the gate open lets the animals out. So a fence gate, a wooden door or a
trapdoor the bot opened is shut behind it, the way a player shuts a pen's gate:

- **From a block past it.** The pathfinder opens a closed gate on a route with a click from the step before.
  With `close_gates` on, the route also gets a click on the same gate once the bot stands a block past it: it
  stops, turns, shuts the gate and walks on. A route that ends a block past the gate shuts it there.
- **Once through it, whoever opened it.** A door or trapdoor a skill or model-written code opened (a hatch over a
  ladder climbed up through, a door opened beside a bot standing stuck, a click in the model's code), and one a
  walk opened with no step to shut it
  (a route that ended in the doorway), is shut from where the bot stands once it has been through and is out of
  the way: out of the doorway, and for a door out of its swing. One it opened and never went through is shut
  after eight seconds. This is Mindcraft-CE's `door_closing` mode, under its name and in its place in the list:
  at every round of the modes it shuts each with one click in passing, while the action goes on. After three
  clicks that don't land it stops trying; a later walk near the gate may still shut it.
- **Only what the bot opened.** A gate it found open is left open, one someone opened while the bot was on its way to it
  too, and so is one that someone else shut or opened again after it. Mindcraft-CE's `door_closing` also went round
  shutting doors others had left open within ten blocks; that part is left out, as a pen's gate may stand open on
  purpose.
- **Not on anyone.** When a player or a mob stands in the gate (a cow that followed the bot through) the click
  is passed over; an item, an orb or an arrow lying there doesn't count. The gate stays the bot's to shut, and
  a walk from near it shuts it first once it is clear, with no stop for it before then.
- **Not on a way back.** A route that walks back through the gate leaves it open, and so does one that ends
  in it; while that walk lasts, the gate is the walk's.
- **Only from within reach.** A gate opened earlier is shut from a later walk only when the bot's eyes are
  within the game's reach of it (4.5 blocks), below or above as well as along the ground. One out of reach
  stays the bot's to shut for two minutes, for a walk that comes back near it, and is then let go.
- **Only the walk's own click.** Once a walk ends (reached, stopped, swapped for another, or the bot dies on
  it), its click that would have shut a gate is no longer coming: a later click on that gate, such as a skill
  asked to open it, goes out as asked.
- **Only clicks that went out.** What the bot opened is learned by watching every click of the bot's on a block
  (an observer of the `ACTIVATE_BLOCK` pipeline), whoever made it, from the block as it was before the click. A
  click refused (out of reach, or for lava, fire or TNT) or passed over opens nothing. A door is two blocks: a
  click on its upper half counts for the door. The shutting clicks go through the same pipeline, so the bands
  that guard a click see them too.

The profile's `door_closing` mode is the switch for one bot: off, it shuts nothing, on a walk or after one, and
`close_gates` decides whether the mode is there at all. Iron doors and iron trapdoors are left alone: a hand
doesn't open them.

It is the same on Bedrock: a walk opens a shut gate and shuts it behind the bot, and goes through one that stands
open and leaves it so.

## Lava, Fire and TNT

A bot that may not break a wall could still pour lava over it, set it alight or blow it up. So three things
are kept at a distance from every block the bot may not break, and from every player and animal it leaves
alone:

| In the bot's hand | Kept this far from someone's things | What counts |
|---|---|---|
| A lava bucket | 6 blocks | Any protected block, any player, any animal that is left alone |
| Flint and steel, a fire charge | 4 blocks | The same, but of blocks only those that burn: wood, wool, leaves, bookshelves, hay. A portal's obsidian frame or a stone wall holds no fire back |
| TNT, placed | 8 blocks | Any protected block, any player, any animal that is left alone |

Farther away than that, each is used as freely as ever. Nearer, it is refused with what is at risk:

> Using flint_and_steel at 2, 64, 4 refused: fire this close to oak_planks at 4, 65, 4 could set it alight. Use
> it at least 5 blocks from anything built that burns.

The blocks count under `protect_builds`, players under `protect_players` and animals under `protect_animals`.
What the bot built to stay counts as a build too: it doesn't burn its own house down.

A click on a block that takes the click itself, opening or toggling it, uses nothing in the hand, so it is
never asked about: the bot opens a chest, crafts at a table, sleeps in a bed or goes through a door with lava
or TNT in its hand, beside any build. Crouching, a click goes to the item, and is asked about. So is flint and
steel on a block of TNT, which lights it.

## Chests

With [chest sorting](chest-sorting.md) on, the bot keeps a chest book of whose each chest is, from what players
tell it. Chest sorting's own commands follow the book. `protect_chests` holds everything else to it: the chest
commands Mindcraft-CE comes with (`!takeFromChest`, `!putInChest`), which use whichever chest is nearest, and
code the model writes.

| Chest | A player asked | The bot's own idea |
|---|---|---|
| The bot's own, shared, or [another bot's that shares it](chest-sorting.md#chests-of-bots-that-play-together) | Taken from and put into | Taken from and put into |
| `loot` (a player said it is a found chest) | Taken from and put into | Taken from only |
| A player's | Taken from and put into | Left shut: the result says to ask that player |
| Nobody has said whose | Taken from and put into | Left shut: the result says to ask a player whether it may |

- **Only the bot plainly on its own idea is refused:** prompting itself, or working through a goal with no
  player in the conversation. When it can't tell who is behind a request, it counts as asked, so a player is
  never refused on a guess.
- **Looking in is never refused.** The bot opens a chest to see what is in it, remembers that, and can then ask
  a player about it.
- **A chest nobody has spoken for stays shut until a player speaks.** It may be loot out in the world or it may
  be in someone's base, and a wrong guess would loot the base. A player says "that's a found chest" and the
  model marks it `loot`; the bot can't mark one loot by itself.

> Nobody has said whose the chest at 12, 40, -30 is, so it may be someone's: you may not take from it on your
> own idea. Ask a player whether you may. If they say it is a found chest that is nobody's, mark it with
> !markChest(12, 40, -30, "loot", "same") and it is yours to take from.

With chest sorting off there is no chest book, so nobody can say whose a chest is and this rule does nothing:
chests are used as in stock Mindcraft.

## Where It Is Enforced

| Where | What it covers |
|---|---|
| The pathfinder's "may I break this block?" | Every route by every skill: walks, block collecting, getting past a blockage on a remembered way. It also decides which blocks `!collectBlocks` may take, so it fells trees and leaves cabins |
| A remembered way that is blocked | With [world memory](world-memory.md) on: when someone's block stands across a way the bot walked before, the bot neither digs past it nor round it, and the rest of that trip digs nothing at all, so it can't tunnel through the natural ground beside a wall into someone's base. It says what blocks the way and goes by another way it knows, or stops |
| The price of a step | Every route search pays a little to step into a protected area, so routes go round one when that is short |
| The bot's own dig | Commands, skills and model-written code, and the pathfinder's digging when its plan was made before the bot could see what it was digging |
| The bot's own attack | Every hit, by a command, a skill, a mode or model-written code, and every target the combat plugin is set on. A full blow with a sword is struck from a hop when its arc would reach someone else ([above](#beside-what-it-fights)). With `protect_players` on, the model has no `!attackPlayer` command either |
| The bot's own arrows | Every bow shot, by a skill, a mode or model-written code: as the bow is let go, the arrow's flight is worked out from where the bot aims and how long it drew, and if the first one it would hit is a player or a mob left alone, the draw is put down and no arrow flies. The bow skills pick only targets they may hit ([core hook](core-hooks.md) 72) |
| The bot's own placing and using | A lava bucket emptied, flint and steel or a fire charge used on a block, TNT placed: by a command, a skill or model-written code. It is asked only with one of those in the bot's hand, and not for a click that opens or uses a block (a chest, a table, a bed, a door) |
| Where a target is picked | `!attack`, hunting, self-defense and the [threat reflexes](threat-reflexes.md) ask which mobs are left alone before they pick one ([core hook](core-hooks.md) 72), so the bot goes for one it may attack, and backs away from a hostile mob it may not. A fight asks again before every swing, so a mob named or tamed mid-fight is let go, and a named creeper is backed off from without the hit |
| The chest skills | `takeFromChest` and `putInChest` ask before they walk to the nearest chest ([core hook](core-hooks.md) 73), so `!takeFromChest`, `!putInChest` and model-written code that calls them get the reason as their result |
| The window of an opened chest | Every way of opening a container hands back a window whose `withdraw` and `deposit` ask first, so model-written code that opens a chest with the bot's own `openContainer` is refused as it takes or puts. So do the bot's lower calls while that window is open (`clickWindow`, `transfer`, `moveSlotItem`, `putAway`, `putSelectedItemRange`): a move out of one of the chest's slots is taking, a move into one putting. Chest sorting's own openings go by the chest book already and are not asked about again |

## Is It Fair?

The rule only ever forbids, and it reads the world as the bot knows it. With [fair play](fair-play.md) on,
that is what the bot sees and remembers; a cell it knows nothing about is unknown, never read from the world.
So it can make the bot more careful than a player, never better informed. With fair play off, or set to see
all around, it reads the world as stock Mindcraft does.

Of a mob it reads what the game sends every player near it: its name tag, whether it is tamed, young or on a
lead ([edition-seam.md](edition-seam.md)). A fence the bot hasn't seen holds nothing in, and a cell it knows
nothing of is no way out either: an animal behind a fence the bot sees part of is fenced in, and one on open
ground whose far side is out of sight is not.

## Settings

In `settings.js`:

```javascript
"good_neighbor": {
    "protect_builds": true,       // the protection rule above; false turns it off
    "protect_chests": true,       // on its own idea, no taking from or filling others' chests (needs chest_sorting); false turns it off
    "protect_animals": true,      // no attacking mobs that are someone's, or young animals; false turns it off
    "protect_players": true,      // no attacking other players; false turns it off
    "close_gates": true,          // shut a gate, door or trapdoor the bot opened behind it; false turns it off
    "break_out": true,            // shut in on every side, break out through anyone's blocks; false: only its own and other bots'
    "protected_areas": [          // places where nothing is broken, natural or not
        // { "name": "Base", "min": { "x": 0, "y": -64, "z": 0 }, "max": { "x": 40, "y": 320, "z": 40 } },
        // { "name": "Farm", "x": 100, "z": -20, "radius": 16, "dimension": "overworld" },
    ],
},
```

An area is a box with two corners, or a circle on the map with a centre and a radius that reaches from the
bottom of the world to the top. `dimension` is optional. Players add areas of their own in the game
([above](#protected-areas)); those are kept beside the settings, not in them. It works with fair play on or off.
With world memory off, nothing is known to have been built by someone, and the bot's own blocks are only those
it placed since it started.

With `protect_builds` off the bot may dig through a build, but its routes still go round to a door before they go
through a wall ([route-planning.md](route-planning.md)).

Each switch works by itself: `protect_animals`, `protect_players` and `close_gates` need neither
`protect_builds` nor world memory.

## Known Limits

- **Some blocks the world made are protected too.** A mineshaft's planks and rails, a village's paths, a
  dungeon's cobblestone, a ruined portal's obsidian: from the blocks alone they can't be told from a player's
  tunnel or house. Wild sugar cane, pumpkins, melons and bamboo are protected for the same reason: a field of
  them is usually someone's farm.
- **Natural ground someone placed is free until the bot sees that it was placed.** Stone or dirt a player put
  up before the bot first saw the spot looks like any other stone or dirt.
- **Rarely, a block that got there by itself counts as built:** dirt an enderman set down, a huge mushroom grown
  where the bot had seen air.
- **A post of logs whose top the bot hasn't seen is taken for a tree** when nothing built touches it where
  the bot has looked. A wall of logs is wider than a trunk and stays protected.
- **Any player can mark a protected area, anywhere,** over ground that isn't theirs too, and the bot then
  breaks nothing there for anyone until that player takes it away. Whoever runs the bot can remove one by
  hand, from `areas.json` in the world's folder under `bots/<name>/neighbor/`, while the bot is stopped.
- **Any player can grant, not only the block's owner,** except for a block the bot built for a player. Of
  other players' builds, the bot doesn't know whose a block is, only that it is someone's.
- **Kept or temporary is judged by how a block was placed.** Model-written code that pillars up or bridges out
  builds kept blocks, as a tower is: the bot may climb back down in that same action, but not in a later one
  unless a player lets it. And an action that builds and then collects in one go can take back what it built
  in that same action.
- **Without world memory, the bot only knows its own blocks from this session,** and whom it built them for.
  After a restart, a wall it built is judged as anyone's would be: by what it is made of.
- **A goal a player set with the self-prompter** counts as the bot's own idea: what it builds for that goal is
  the bot's own build, not the player's.
- **Leaves the bot only remembers count as grown.** Memory keeps blocks by name, not by state, so leaves out of
  view are taken for a tree's.
- **A pen is judged by its fence, not by whose it is.** The bot's own animals in a pen it built are fenced in
  like anyone's, until a player gives it leave. And any player can give leave to hunt, not only the pen's owner.
- **A big paddock is open country.** One over 256 cells, or reaching more than 16 blocks from the animal, is
  not taken for a pen. Neither is one fenced with blocks an animal can jump (a single row of planks), or one the
  bot has seen none of the fence of.
- **Only mobs are covered.** Armor stands, item frames, boats and minecarts are not, nor a villager with no
  name tag outside a pen.
- **An arrow's flight is worked out, not watched.** A mob that steps into the way after the bow is let go is hit, and a shot at a target far off is judged by where that target stands as it is let go.
- **An arc is judged as the blow is struck.** Someone who walks into it in that moment is hurt, and so is one the bot doesn't
  see. With no room over the bot's head to hop, the arc goes out.
- **The bot doesn't hit back at a player,** nor at a tamed wolf set on it. All it can do is get away.
- **Lava, fire and TNT are stopped at the bot's hand only.** Lava the bot lets loose by digging out what held
  it back, a block set with `/setblock` in cheat mode, a dispenser the bot loads and a creeper it leads to a
  wall are not. And the distances are rules of thumb: lava runs farther down a slope, and fire climbs.
- **The chest rule needs chest sorting.** Whose a chest is comes from its chest book. With `chest_sorting` off,
  `protect_chests` does nothing.
- **A player who asks is believed.** Any player can have the bot take from any chest, another player's too.
  Refusing a player is not built.
- **A chest in a minecart or a boat is not held.** The chest book knows chests that are blocks; one opened with
  `openEntity` is nobody's to it. Breaking a chest to spill it is the build rule's to stop: a chest is not
  natural ground, so with `protect_builds` on the bot breaks none but its own.

## For Developers

The code is in `src/agent/neighbor/`:

| File | What it does |
|---|---|
| `src/agent/library/natural_blocks.js` | Natural ground by name, what a trunk and a canopy are, what grows beside a trunk |
| `placing.js` | Whether a block the bot just placed is to stay (kept) or only got it somewhere (temporary) |
| `trees.js` | The natural-tree test, over a reader of what the bot knows |
| `protect.js` | The rule: why a block may not be broken, or nothing. Other modules may add a permit for blocks they know more about (farming, for crops; stuck recovery, for the bot's own blocks when they shut it in): it can free a block (the bot's own kept blocks too) or add advice to its refusal, never protect one, and protected areas come first |
| `named_block.js` | The block `!breakBlockAt` was told to break, which may be one of the bot's own build |
| `grants.js` | Blocks a player let the bot break: reading `!allowBreak` from a player's own chat message, keeping each grant for one break and ten minutes |
| `mobs.js` | The rule for players and mobs: why one may not be attacked, or nothing. It is handed everything it reads of a mob |
| `sweep.js` | Who stands in the arc of a sword's blow, by the game's own measure |
| `pens.js` | Whether an animal is fenced in, over a reader of what the bot knows |
| `hunt_leave.js` | Animals a player let the bot hunt in a pen: reading `!allowHunt` from a player's own chat message, keeping each leave for its number of animals and ten minutes |
| `gates.js` | Gates, doors and trapdoors left as found: which the bot opened, the click that shuts each from a block past it on the route, when that click is passed over, and which to shut from where the bot stands once it is through |
| `hazards.js` | The rule for lava, fire and TNT: why one may not be used at a spot, or nothing |
| `areas.js` | Protected areas players mark in the game: reading `!protectArea`, `!unprotectArea` and `!protectedAreas` from a player's own chat message, keeping the areas per world, and pricing a step into one for every route (`src/agent/library/route_search.js`) |
| `player_words.js` | Hears what players type before any model does, for the words only a player can say (`!allowBreak`, `!allowHunt`, `!protectArea`) |
| `enforce.js` | Puts the rules under what a route may dig (`ROUTE_DIG`, `src/agent/library/route_search.js`), the bot's `dig`, the bot's and the combat plugin's `attack`, the bot's `placeBlock`, `activateBlock` and `activateItem`, the bot's `deactivateItem` with a bow drawn (by `line_of_fire.js`), and the bot's `openBlock` (the windows it hands back): each in a band of the body's pipeline over that method (`src/agent/body/points.js`). It also hands each route to `gates.js` before it is walked (`path_update`), watches the bot's clicks for the gates it opened (an observer of `ACTIVATE_BLOCK`), and clicks shut the ones due (`shutBehind`) |
| `line_of_fire.js` | What an arrow let go now would hit first: its flight tick by tick, as the game moves it, against the mobs round the bot and the blocks it knows |
| `rules.js` | Turns the `good_neighbor` setting into the rules: each one on unless the setting turns it off, and all off when neither it nor fair play is set. Fair play's policy reads them from here too |
| `install.js` | Takes the rules, builds the reader (fair play's view, or the raw world), and guards the bot: the rule for builds and the rule for players and mobs, each under its own setting, and the gate closer with its `door_closing` mode |

It is a module on the agent's list (`src/agent/modules.js`, [framework.md](framework.md)), which
[core-hooks.md](core-hooks.md), row 30, says more of. The skills and modes that
pick a target ask it through `src/agent/library/mob_rule.js` (core hook 72), through the `MOB_RULE` slot (`src/agent/library/points.js`) the module answers. The chest rule itself is chest
sorting's (`useOne` in `src/agent/storage/take_put.js`, read from the chest book): `src/agent/storage/install.js`
answers the `CHEST_RULE` slot with it (`src/agent/library/points.js`, asked through `chest_rule.js`), where the chest skills ask it (core hook 73) and
`enforce.js` asks it for a chest window. Its tests are
`tests/neighbor/*.test.js`, and `tests/live/neighbor_scenarios.js` checks it on a real server.
