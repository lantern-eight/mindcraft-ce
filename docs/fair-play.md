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
| **Hearing** | Sounds the server actually sent: mobs, doors, trapdoors and gates, chests and barrels opening and closing, a mob's footsteps, and explosions, reported as "zombie (north-east, close)" or "door (opened) (east, near)"; a creeper's hiss and a bow's twang are told apart from a mob's other noises, as "creeper (hissing)" and "skeleton (shooting)", and so is the scream a ghast gives before each ball. The shots of a ghast and a dragon carry ten times as far as the rest, and a blaze's and a wither's twice. A direction and a rough distance, never coordinates. Other players' footsteps aren't heard: the server never sends them |
| **Name tags** | Players within 64 blocks whose name tag is on the bot's screen are known even through walls, unless they are sneaking. Vanilla shows name tags the same way |
| **The locator bar** | A player on it is known by the way to them, a rough distance and whether they are well above or below, as the bar shows a person. Whoever hides from it is not. A position is never told ([finding players](finding-players.md)) |
| **Where a player looks** | For a player in plain view who speaks: where they stand, which way they look, and the first block on that line, if the bot has seen it. Past a spot it has never seen, only the way ([where they look](finding-players.md#where-they-look)) |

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
  the way it faces, and holds another key for a moment where that would take its side into a cactus, a berry bush or a fire
  beside the way; and it looks down before it jumps to build a pillar under itself. A jump on a walk waits,
  the bot standing, until it faces the way it jumps: a sprinting jump throws a player the way they face,
  whatever keys they hold. Hanging on a ladder or a vine with no key held, it holds sneak through a turn, as a
  player holds on, so it doesn't slide down while its head comes round to a trapdoor it is about to click.
  And sliding to a stop with no key held (waiting for that jump, while the walk plans its route again, or stopped
  by whatever runs next), it holds sneak where the slide would take it off its block onto something that hurts, as
  a player stopping at an edge does, and lets go once it stands or a key is pressed. What hurts is a fall of more
  than three blocks, lava, fire or powder snow at any depth, and a solid block that is no ground: magma, a cactus,
  a campfire, a spike, brittle ice (`src/agent/library/no_ground.js`, the list the staircase of `!digDown` goes by
  too). A step down a hillside is no edge. A click on a chest or a door waits for the slide to end, as sneaking
  would place what is in hand instead, and a block placed meanwhile is placed sneaking. On Bedrock Edition, where
  the server moves the player, a slide gets slower and slower and goes on a little longer, and so does the hold.
  With a key pressed, on a walk or in a fight, it holds sneak only where one of its next two steps has nothing under it but a
  fall that would kill it or cost five health or more (not water, a vine or a ladder). Ground its side only touches, or that
  holds no more than a hair of its body, is nothing under it. Only a walk with no other way
  out takes such a step ([stuck-recovery.md](stuck-recovery.md#a-longer-drop)), and there the hold lets go, so what it
  stops is a corner cut too close. It reckons with where a step down at a run would land it, past a narrow ledge or on it,
  and with the end of a vine it slides down. A jump is reckoned to its end before it is made:
  one that would fly over the ledge it is for is made sneaking, which is shorter, and one that lands nowhere is not made.
  When the walk is planned again in the middle of a jump, the bot steers itself down onto something first.
  This makes such falls rare, not impossible: the server can put the body a little farther out than the bot reckons, so on
  a walk among narrow ledges over a deep ravine it still falls now and then.
  A turn ends where the
  server sets its facing, as a teleport does, rather than swinging it back toward what it was turning to. To
  dig a block it turns only as far as the nearest part of the block it can see, a little in from the edge,
  as a player moves the crosshair just onto it, not to the block's middle: digging a staircase, that was
  most of a second each block.
- **While it walks, it looks a little down,** 25° below level, at the ground a few steps ahead, as a player
  does. Looking level, the ground closer than about 2.3 blocks is below the screen, and the bot would step
  onto ground it had never seen. Touch covers the cells around its feet either way. On a step up it looks
  level, as a player looks up a stair: tilted down, the cell its head goes into is above the screen. On a
  step down it looks 50° down, at the floor it steps onto: underground a cell never seen counts as rock, and
  a hole it steps into could be over a deep drop. A route can ask for a glance up or down while the bot walks
  (at a block it is about to dig without having seen it): the walk's look takes that pitch for a moment, then
  goes back to the ground ahead.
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
| **Reach** | Clicking, digging, placing against or hitting something needs it within a survival player's reach of the bot's eye (on Java 4.5 blocks for a block and 3 for a mob, on Bedrock 5 and 3) **and in view right now**. To place a block, the side being clicked must be in view. Under a narrowed field of view the bot turns to face a block within reach before clicking, digging or placing against it, as a player does; one behind a wall is still refused. It doesn't turn to hit a mob: what swings at one looks at it first. A fireball is aimed at a block wide of itself all round, as the game aims a player's hand at one, and is judged by where it has flown to, not by where the server last put it |
| **No sprinting when hungry** | At 6 food or less (three drumsticks) the bot walks until it has eaten, as the game has a player do on both editions: a sprint ends when the food falls that far, and none begins, whoever asks for it. Its routes plan no jump that takes a sprint meanwhile, and one planned before it got hungry is planned again. A server doesn't check this, so stock Mindcraft goes on sprinting. Creative and spectator mode are left out, as in the game |
| **No slash commands** | A chat message that would run a slash command is dropped before it reaches the server, except whispers (`/tell`, `/msg`, `/w`). mineflayer sends a long or many-line message in pieces, and a piece starting with `/` runs as a command (on Java before 1.19, also one starting with spaces and then `/`), so every piece is checked. A line of the message that is a command stops the whole message. A `/` that a cut puts at the start of a piece is where the length happens to put it, so it is swapped for a slash that looks the same (`∕`) and the message is sent. Formatting codes (`§`) and control characters, which a player can't type and a server kicks for, are taken out of what the bot says |
| **No cheat mode** | Mindcraft's `cheat` mode stays off whoever asks: the model, a player typing `!setMode("cheat", true)`, a profile, or generated code |
| **Never an operator** | If the server makes the bot an operator, or puts it outside survival, it stops acting and says why until that is undone |
| **Model-written code** | Runs in a compartment that is handed a stand-in for the bot: reads are copies, searches answer from what the bot perceives, actions go through the same reach rule, and the protocol client, raw world and events simply aren't there. `allow_insecure_coding` is still off by default |

A refusal is a message the model can act on, for example:

> You can't see the block at 3, 1, 0 from here, so you can't open it. Move to where you can see it.

## How the Bot Plans a Route

The pathfinder turns "go there" into steps. Stock, it plans over every loaded block. With fair play on, it
plans over what the bot knows: the blocks in view or remembered as they were last seen, with ground it has
never seen taken for open ground on the surface and for rock underground. As it walks it looks at the way
ahead and plans again when a step turns out not to be there, and it never drops onto ground it hasn't seen.

That is this fork's route planning, a module of its own (`src/agent/legs/`), and
**[route-planning.md](route-planning.md)** tells all of it: what each kind of unseen cell counts as, what a
route looks at as it goes, and what each kind of step costs. `route_planning: "all"` turns it off under fair
play, and routes are planned over every loaded block, as stock Mindcraft does.

## What Changes for the Model

- `!nearbyBlocks` and `!entities` (and the state summary built from them) list only what the bot perceives.
- `!entities` adds lines such as `heard: zombie (east, close)` for sounds whose source isn't in view. A
  creeper's hiss and an explosion are listed even in plain view. Through a player's screen the line also
  says which side of the bot it came from: `heard: zombie (behind you, south, close)`.
- A creeper's hiss or an explosion close by also reaches the [creeper reflex](threat-reflexes.md) the
  moment it is heard, with the same direction and distance band and nothing more.
- Through a player's screen, `!entities` says that only what is in front is listed, and `!lookAround`
  turns the bot round to look every way, three or four looks, each held until world memory has taken it in. It
  answers with what came on screen:

  > Looked around.<br>
  > About: 3 sheep (the nearest 24 blocks north-east), 1 zombie 30 blocks west.<br>
  > Land: north woods, 24 higher; east water; south open land, water 112 blocks off; west hidden by what stands close.<br>
  > Standing there: a village at 52, 68, -31, 44 blocks north-east; 1 chest 12 blocks east, 1 bed 14 blocks east.<br>
  > Cave openings: at -14, 70, 9, 19 blocks west, going down.

  The land is [the far, rough half of sight](perception.md), out to 160 blocks. In a cave, with next to none in view,
  nothing is said of it. What stands there and the ways into a cave come from [world memory](world-memory.md), when that is
  on. Another module adds its line at the point `LOOK_ROUND` ([framework.md](framework.md)).
- A skill that searches (`!collectBlocks`, `!searchForBlock`, `!searchForEntity`, `!attack`) looks round
  first when it found nothing, or only something more than a step or two away, unless the bot has looked
  every way from about there in the last fifteen seconds. What the bot saw before, memory already answers.
- `!searchForEntity`, `!attack` and `!useOn` that still find no such mob turn to where one was last seen (in the last minute) or heard (the
  last half minute), up to three places, each held a moment. When none is there either, the answer says where that was: "The
  last sheep heard was 4 seconds ago: east, close." And it says where the bot remembers some
  ([world-memory.md](world-memory.md#what-a-search-adds)).
- A long walk along a [corridor](corridors.md) looks round before it picks its way, and again where a leg of
  it failed, so the land far off is known on every side, not only the side the bot happened to face.
- Gathering picks up only the drops the bot can see. When a block it broke gave nothing, the bot looks at
  the floor where the block was, and if no item is to be seen there, steps over to the hole when it is at
  or below its feet, and looks again. A drop at the bottom of a hole beside the feet can hide behind the
  block the bot stands on, or below the screen, and it was left on the ground. The drop of a block broken
  above the feet, such as the top log of a tree, falls and spreads as it does: the bot looks for it on the
  ground under where the block was, a few blocks round. The bot never knows where the drop is, only where
  the block was. Seeing all around there is nowhere to turn to, so it waits a moment and picks up again if a
  drop has come into view there: one can show up, or come to rest in sight, after the first pickup looked.
- With world memory on, `!recall("sand")` lists the nearest sand the bot remembers seeing: where, how far,
  which way, how long ago. Searches like `!searchForBlock` use the same memory.
- "Could not find any sand" now means "haven't seen any". An empty-handed search says so, so the model
  explores instead of giving up.
- A skill given a spot by its coordinates (`!placeHere`, the `placeBlockAt` tool, `breakBlockAt` and
  `tillAndSow` in generated code) looks at the block there before deciding anything from it. When the bot
  doesn't know the block, it walks within three blocks and looks; one still hidden is reported as "can't
  see the block at …", never by name. `placeBlock` places against a side the bot can see. A stair given a
  facing is clicked looking that way, from a spot where the bot can see the side it clicks.
- The building tools (`building_tools`, off by default, native function calling only) read what the bot
  knows, as the searches do: `inspectBlock`, `inspectBlocks` and `inspectBuilding` give a spot it hasn't seen
  as unseen (`"seen": false`, an `unseen` count, an `unseen` entry in the palette), never as the block the
  server sent, and apart from unloaded, so the model knows to go and look. From outside, a house shows its
  outer walls and whatever is in view through the door and the windows; the rooms and the far walls are
  unseen until the bot walks in. A block the bot remembers but can't see now is given by its name, and when
  memory kept only the name, without its state (`"stateSeen": false`): a stair out of view is a stair, not one
  facing the way a new stair would, and a crop is one of unknown age. `placeBlockAt` doesn't answer "Already matches" for a spot the bot hasn't
  seen: it goes to place there, looking first. A door or bed half already in place whose other half's spot the
  bot hasn't seen is answered as `unseen`, not "Already matches"; cheat mode sets both halves, seen or not, as
  it does the target. A `walkToCoordinates` that fails reports only the blocks round the bot that it knows
  ([block-state-tools.md](block-state-tools.md)).
- `!digDown` digs a staircase, one block forward for each block down, the way the bot faces. Each block it
  will stand on is in view before it steps onto it. It stops at lava or water it uncovers, a drop of more
  than two blocks, or a block it can't dig, and says which.
- `!goToSurface` climbs to the highest ground the bot knows of above it, looks again from there, and stops
  under open sky. It no longer names the height of a surface it hasn't seen. Where that is the top of a lake, it looks
  round for the shore and swims to it, or says that there is none in view.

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
| `sight` | `"rays"` | `"open_face"` (a block on screen counts as seen if any side touches a see-through cell), `"all"` (no limit) |
| `ores_through_walls` | `false` | `true` |
| `containers_through_walls` | `false` | `true` (chests, barrels, furnaces, hoppers) |
| `stations_through_walls` | `false` | `true` (crafting tables, beds, doors, anvils) |
| `mobs_through_walls` | `false` | `true` (living mobs; not dropped items, arrows, boats or armor stands) |
| `players_through_walls` | `"nametag"` | `true`, `false` |
| `fov_degrees` | `70` (Java's default: a 16:9 screen 70° tall, about 102° across) | the game's field of view, the screen's height in degrees: `30` to `110`; or `360` to see all around |
| `turn_speed` | `180` (a player on a controller: a half turn in a second) | degrees a second, `30` to `3600`, or `"instant"` (mineflayer's own: the facing changes at once). Every turn is made a step each game tick at that speed, the fight's and the reflexes' too, so no look is a free look round |
| `sight_distance` | `"server"` (whatever is loaded) | a number of blocks |
| `entity_distance` | `64` | blocks |
| `hearing_radius` | `16` | blocks |
| `route_planning` | `"seen"` | `"all"` (routes are planned over every loaded block, as stock Mindcraft does) |
| `sprint_when_hungry` | `false` | `true` (sprints at 6 food or less too, as stock Mindcraft does) |
| `interact_through_walls` | `false` | `true` (keeps the reach limit, drops the "in view" rule) |
| `reach_blocks`, `reach_entities` | `"survival"` (the game's own: 4.5 and 3 on Java, 5 and 3 on Bedrock) | a number of blocks |
| `slash_commands` | `false` | `true` |
| `slash_allowlist` | `["tell", "msg", "w"]` | a list of command names |
| `cheat_mode` | `false` | `true` |
| `generated_code` | `"wrapped"` | `"off"` (refuse to write code), `"raw"` (stock behavior, for measuring only) |

A misspelled switch is an error at startup, not a rule silently left on, and so is a number out of range: a
negative hearing radius, or a field of view outside the game's 30 to 110 degrees (other than 360). Changed on the
MindServer page while the bot plays, such a mistake is turned down with the reason.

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
  few degrees more above and below. Its renderer reads no light level, so a dark cave or the land at night
  comes out in daylight. So under fair play the camera is off: native vision (`native_vision`), and the older
  `!lookAtPlayer` and `!lookAtPosition`, which the agent doesn't have: the `vision` module that gives them is off
  ([native-vision.md](native-vision.md)).
- **Good-neighbor rules:** the bot doesn't break other players' builds, doesn't attack other players or their
  animals, and on its own idea doesn't take from or fill their chests ([good-neighbor.md](good-neighbor.md)).
- **The code runner isn't a CPU sandbox.** Every loop in model-written code checks for a stop, so a loop that
  never waits ends at the code's time limit (`code_timeout_mins`, ten minutes by default). Until then it stalls
  the agent, which can't read a stop command meanwhile; with the limit off (`-1`) it runs for good. Keep `allow_insecure_coding` off unless you need it.

## For Developers

What the bot sees and hears is [perception](perception.md), a module of its own in `src/agent/perception/`:
the sight geometry, the one place that reads raw world data, and the rules of sight. World memory and
corridors use it with fair play off too. Fair play is the rules on top of it, in `src/agent/fairplay/`:

| File | What it is |
|---|---|
| `policy.js` | Turns the settings into one frozen object of rules: perception's rules of sight, and fair play's own |
| `fair_queries.js` | The answers `world.js` searches with (the `WORLD_QUERIES` slot), where the through-walls switches are applied |
| `reach_guard.js` | Reach and line of sight for clicking, digging, placing and hitting |
| `dig_aim.js` | Where the crosshair goes to dig a block: the nearest part of it in view, as a player aims |
| `turn_speed.js` | Every turn of the head at a player's speed, and the walk on the keys while it comes round |
| `blocks_once.js` | The blocks round the bot for the two below, each asked of the world once a tick |
| `steer_clear.js` | The keys of a walk that keep its side off what pricks or burns beside the way |
| `holds.js` | The sneak that keeps a bot with no key held on a ladder or at an edge, and a walking one off a deadly drop: the one place that holds and lets go of it |
| `hungry_legs.js` | No sprint for a bot too hungry to: the key held up, and routes that count on none |
| `chat_guard.js` | What the bot may send in chat: no slash commands in any piece of a message, and nothing a player can't type |
| `fair_bot.js`, `code_runner.js` | The stand-in bot and the compartment for model-written code |
| `commands.js` | The "not found means not seen" sentence added to an empty-handed search. `!recall` comes with world memory |
| `walking_gaze.js` | Where the bot looks while it walks, so that the ground ahead of its feet is on screen |
| `idle_look.js` | Where the bot looks with nothing to do, in the place of Mindcraft's `idle_staring`, and while it waits for something |
| `round.js` | What `!lookAround` answers: who came on screen, and how the land lies on each side |
| `missing_drop.js` | Looking round for a drop that didn't come into view |
| `index.js`, `install.js` | The module ([framework.md](framework.md)): when it is on, and everything here put at its points for one agent |
| `wiring_check.js` | The check at each spawn that a buried block is unknown to `world.js`, so a wiring mistake can't fail open |
| `vision_rule.js` | Whether the camera may be used (native vision, `!lookAtPlayer`, `!lookAtPosition`): not while fair play limits sight, since it draws dark places lit |

**What depends on the edition of the game.** How block states are numbered, how a chunk section lists the
blocks it holds, which sounds the server sends and how it tells the bot it is an operator are asked for by
name from the edition seam (`src/agent/edition/`), never read straight from game data, chunks or packets.
Sight's tables, the block search, hearing and the operator check all go through it, and so do world memory
and chest sorting. [`edition-seam.md`](edition-seam.md) lists every question with Java's and Bedrock's
answers, and says when new code has to ask it.

**How it hooks into Mindcraft.** Nearly every search in Mindcraft goes through `src/agent/library/world.js`.
Those calls pass through the bot's world queries (`world_queries.js`), a slot that fair play answers for its bot.
That is why commands, skills, reflexes and prompts all became fair without being edited one by one. Every
edit to a Mindcraft file is listed in [`core-hooks.md`](core-hooks.md).

**How route planning hooks in.** `fair_legs.js` answers what the pathfinder asks of the world as it plans
(`src/agent/library/route_search.js`) from perception. [route-planning.md](route-planning.md), "The Files", tells how.

**Writing or porting a skill.** Plan walks with the pathfinder, never with a search of your own over
`bot.blockAt`, so that fair legs cover them. Find blocks and entities with `world.*`, never with `bot.findBlocks`,
`bot.findBlock`, `bot.nearestEntity`, `bot.entities` or `bot.players[name].entity`. A test
(`tests/fairplay/fairplay_raw_search_lint.test.js`) fails the build if one of those appears outside perception and
fair play. Don't send slash commands, write the bot's position, or touch `bot._client`.

**Tests.**

```bash
npm test                                      # all unit tests; fair play's are tests/fairplay/*.test.js, perception's tests/perception/*.test.js
node tests/live/fairplay_scenarios.js         # the whole stack on a real server, about 90 seconds
node tests/live/fairplay_scenarios.js --no-world-memory   # the same, with world memory off
node tests/live/legs_scenarios.js             # route planning (src/agent/legs/): a wall and a trench not seen from the start, and a long trip
node tests/live/look_first_scenarios.js       # skills given a spot look first; digDown's staircase; goToSurface
node tests/live/fairplay_perception_smoke.js  # perception alone on a real server
```

The live tests need Node 22, Java 25, and `MC_TEST_SERVER_JAR` pointing at a Minecraft 26.4 server jar
(`MC_TEST_VERSION` names another version; its jar is found beside the one named when the two differ only by
the version in the file name, `server-26.4.jar` and `server-26.3.jar`).
They start their own throwaway server, build each scene from the server console, and make no model calls.
`tests/live/fairplay_perception_bench.js` times perception on a world of normal terrain from a fixed seed, and
compares the timings with those of the release the checkout is built on (on the "Release X" commit, the one
before X) in `tests/live/perception_bench_results/`, a file for each release. It is run once per release, with `--record` to save the
new result, which it refuses once X's tag is on the branch; `--port=N` times against a server already running instead.
