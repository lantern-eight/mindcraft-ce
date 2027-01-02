# Nights and Deaths

A bot that plays for hours on its own dies now and then, and has a night to get through every twenty minutes. This page
is about what helps it past both without a person watching.

- [At Nightfall](#at-nightfall)
- [Shelter](#shelter)
- [Beds](#beds)
- [After a Death](#after-a-death)
- [Settings](#settings)
- [Is It Fair?](#is-it-fair)
- [For Developers](#for-developers)

## At Nightfall

A bot that has a bed is in it as the night falls, [by itself](#to-bed-by-itself), and nobody is asked. With `nights` on, any other
that is out in the open as the sun goes down has the night brought up:

1. **The Brain is told, once a night,** when it has a job or a goal to decide about: [the bed it
   has](#the-bed-for-tonight), its [home](world-memory.md#home), its blocks and food, the hostile mobs in view, and what it can do about it.
2. **When it has decided nothing half a minute later,** and the bot is still in the open, the bot sees to it by itself:
   it sleeps where it can (a bed near, the one it carries, or its own within 48 blocks), and
   otherwise shuts itself in. A bot without a Brain, or with nothing to do, goes straight to this, and asks no model anything.
   A job given is a decision. One that ends is none, nor is a follow that a helper takes up again by itself.

It leaves a job a player asked for alone, finishes what it is at by itself (setting a torch), and doesn't dig itself in
beside a player or by a lamp, unless it is in
danger there: hurt with a hostile mob in view, or with one within eight blocks. Another bot is no player here: each sees to its own
night. A [helper](companions.md#a-helper-and-its-lead) at work for its lead leaves that for the morning once the lead is in bed or shut in.

**Back from a death at night with nothing on it,** the bot shelters at once, whatever was decided, however often it
happens: running from a mob that is close first, and starting again when a fight cuts it short. So does a bot that is
badly hurt (health 7 or less) with hostile mobs in view.

**By day it is told that it has no bed,** each time it chooses what comes next and until it has one: what a night is like with and
without, how much wool and wood is missing, and where it last saw sheep. `You have no bed. Without one a night is 10 minutes shut in a
hole, and with one it is over in seconds. You have 2 white wool: 1 more of that color. A sheep drops one when you kill it. Sheep you
know of: last seen near -30, 119, -9, 28 blocks north-west.` From the middle of the afternoon it reads how long it is until dark, and is
told once in the middle of a job of its own too. With others in the world it reads that each of them needs one, since only a night
everybody sleeps through is skipped. With a bed of its own out there, it reads where that stands in place of having none: "You have a bed
75 blocks east, at 75, 64, 0." Farther off than 400 blocks that is no bed for tonight, and it reads what another takes as well. These are
facts, and what comes of them is for the model to say. Only a bot that decides for itself is told: a companion, a Brain with goals of its
own as it chooses what comes next, or a bot that prompts itself. A bot at what a player asked for never is. A helper reads, where others
play, that it has no bed and that a night is skipped only when everybody lies in one.

**In the morning the Brain is told that the night is over,** once, half a minute into the day, when it has nothing under way and nothing was asked of it since
nightfall ([agent-system.md](agent-system.md#what-wakes-the-brain-unasked)).

**What counts as the open:** a spot with no roof, and one with a roof that a mob can walk into from outside, such as a pocket
in a hillside with one side open. Leaves are no roof: under a tree is in the open. A hut with its door shut, a roofed spot
with a lamp near and a tunnel deep in the ground are not.

### To Bed by Itself

A night slept through is over in seconds, so with `sleep_by_itself` on the bot goes to bed as the night falls, whoever decides for it
otherwise, and goes on in the morning with what it was at. It takes a bed of its own near by, or the one in its bag, or else the best of
[those it knows](#which-bed) within 48 blocks, and sets out in time to be there. It builds no shelter first. A bed it saw a player sleep in
or knows that one put there it leaves to them.

| It doesn't, or not yet | What comes of it |
|---|---|
| It is at what a player asked for | It goes once that is done, if it is still night. A [helper](companions.md#a-helper-and-its-lead) goes as soon as its lead has gone to bed or dug in |
| It is in a fight, on the run, or a hostile mob is within 16 blocks (8 with a roof over it) | It waits up to 20 seconds. Then the night goes on as below, and it goes to bed once the mob is gone, unless it is shut in by then |
| The last time it lay down with others in the world, the night wasn't skipped | For three nights it lets one of them go first, and shelters meanwhile |
| It tried and couldn't | The night goes on as below |
| A player stopped it on its way there, or in it | It goes to no bed, until somebody asks it for something or the next evening |

Why it isn't in bed stands with [the bed it has](#the-bed-for-tonight) in what the model reads, and in the word at nightfall: "You carry a
bed. You could not go to sleep with a zombie 7 blocks away." Until then it reads that it lies down by itself.

**What a model starts meanwhile waits** until the bot is up again. It reads so, in the result of the job that was cut short and with each
request. Otherwise the next call of that job would take it out of bed a moment later. It is let go on when the bot has lain there for 45
seconds and the night goes on all the same. What a player asks for doesn't wait, and a call that did is turned down then, so that it
doesn't cut in on that. A bot with no Brain reads what a player says between two calls, so the one that waits is turned down for that
as well.

**With others in the world** a night is skipped when everybody lies in bed, or with fewer where the world is set so, and nobody is told
which it is. So it goes to bed with the rest on a night it knows nothing of: bots that play together all do, and their night is over. When it
lay there for nothing, somebody stays up, and it lets them be for three nights. When a night is skipped with somebody up, fewer are enough,
and from then on it always goes. **Whenever somebody else lies down while it is up, it goes too,** out of its shelter when it knows of no mob
close by, since they wait for it. That is up to three times a night. It says nothing of this in the chat. What it found out is kept per world, in
`bots/<name>/nights/<world>/company.json`.

With `sleep_by_itself` off, or the mode `nights` turned off, it goes to bed when it is told to, or when nobody decides.

### The Bed for Tonight

From three minutes before night falls until morning, each request to a model that decides or acts names the bed the bot has, or the
best it knows of:

| What it reads | When |
|---|---|
| You carry a bed. | It has one in its bag |
| You have a bed 70 blocks north, at 12, 64, -70. | One it set up itself stands within 400 blocks, slept in or not |
| The bed you slept in last is 30 blocks east, at 42, 64, 0. | And one it didn't set up |
| There is a bed 12 blocks east, at 24, 64, 3: a villager's, most likely. | Any other within 32 blocks, and whose it is as far as the bot saw: a villager's, one it put down for a player, one it saw somebody lie in or put there |

It is a fact, and no more: what the bot does about it is for the model to say. It is left out while the bot lies in a bed, and once it has
lain in one and the night wasn't skipped.

`!shelter` in the evening names the bed first as well, and is for when it is asked for again: inside one the bot waits until
morning, and the answer would come too late. That is once a night, with a bed in the bag or within 48 blocks. It shuts itself in
at once when a player asks, when it is hurt (health 10 or less) and with a hostile mob within 16 blocks.

Not in creative, on a peaceful world, or in the Nether and the End. The
mode `nights` in a profile's `modes` turns the part it does by itself off for one bot.

## Shelter

`!shelter` shuts the bot in where it is, and it waits inside until morning. It can be asked for from two minutes before
dusk. Earlier than that, only with a hostile mob in view within 16 blocks, as in rain, when zombies don't burn, or with
health 10 or less. Then it waits a minute, or up to three while its health comes back, and comes out again. Otherwise it
says when the evening begins.

It takes the quickest way there is within six
blocks:

| Way | What it does | What it needs |
|---|---|---|
| A pocket in a hillside | Digs two cells into a wall two high, steps in, and closes the two it stood in | Ground it can dig, and two blocks: soft ground gives them |
| A pit | Digs three down beside it, steps in, and closes it over its head | Ground it can dig, and one block: soft ground gives it |
| Walls | Sets blocks round itself and over its head | Ten blocks in the open, fewer against a wall or under a ledge |

A pocket or a hole it stands in already, one body wide, is used as it is: the bot fills what is open of it, a side or the
top. Its own pit after a fight only needs the block over it, and last night's pocket the two it came out by.

**`!stay` at night closes such a pocket first,** when the bot carries the blocks for it. In any other open spot it stays as
it was asked, and its result says which ways the spot is open and to use `!shelter`. By day, for less than half a
minute, beside a player, or where a player sent it to stay out in the open, `!stay` is as it always was.

So a bot with nothing at all can shelter wherever the ground is dirt. On bare stone with no pickaxe it needs a block of
its own for the lid, since stone dug by hand gives none.

- **Each cell is looked at before it is dug.** What lies inside a hill or under the ground the bot can't know, so a plan
  only says where to begin. A pit is dug from its rim, and its floor is in view before the bot steps in. A cave, water,
  lava or someone's block there ends that plan, and another place is tried, up to four.
- **It comes out when the coast is clear.** At sunrise most of the night's mobs are still about, and a zombie takes a while to
  burn, so the bot waits half a minute into the day first. Undead that stand in the shade, spiders and creepers are about
  for longer. So it stays in while it knows of a hostile close by: one it saw in the last 20 seconds, or heard within ten
  blocks in the last 25, and one right over its lid counts by its sound alone. Then it opens one block, looks out, and shuts the
  hole again on a mob within ten blocks. After three minutes of that the command ends with the bot still shut in, and says so.
  It comes out by itself later, and a job that needs a walk opens the shelter at once.
- **It doesn't jump out at what it sees through the hole.** While it looks out, no fight, no run and nothing else it does by
  itself starts, but for getting out of lava or up for air, and the hole is shut again in a moment. Being hit ends that: then the
  bot fights or runs as always. A job it is given starts all the same. And when it means to run from a mob with its own hole only
  just open round it, it shuts itself in again.
- **A hurt bot eats in there.** Health comes back by itself only at a hunger of 18 and over, and takes hunger for it. So with a
  heart or more missing and food enough in the bag to get there, it eats, and goes on while it heals. It keeps the last piece, and
  golden apples. It does the same before it goes to bed.
- **Not with a mob on it.** The bot runs from a hostile within eight blocks first, and says so when it can't get away
  from one. A pit it is driven off from is gone on with when it is back at it. While the last blocks go in, a fight waits,
  unless the bot is hit.
- **A mob that drops in with it is fought** where they stand, with the walls left up.
- **It is opened again:** in the morning, when somebody else [goes to bed](#to-bed-by-itself), when something the bot can't see
  hurts it in there, when such a fight goes badly, and before any walk the bot is sent on. Of walls it takes down one whole
  side. The blocks it closes itself in with are its own to take down ([good-neighbor.md](good-neighbor.md#the-bots-own-blocks)).
  Whatever stops it part way, it is not locked in.
- **Opened before morning, it is not the end of the night.** The bot looks for safety again as soon as it can.
- **A closed room will do.** Behind shut doors, with a lamp, the bot stays as it is.

While it is shut in, a request to the Brain says so, with how long the night still lasts, so that it isn't sent out for
want of knowing.

## Beds

`!goToBed` goes to a bed within 32 blocks. With none there, it puts down the bed the bot carries, sleeps, and picks it up
again. With none in the bag either it walks to a bed of its own within 100 blocks. And when it knows of none nearer, it says where
it remembers some, its own first. A bed takes two cells in a row with ground under both and nothing over them, and no water in them: where the bot stands there may be no
room for that, so it looks for such a spot within eight blocks and walks there. It keeps four blocks from any other bed where it
can, and in the morning picks up its own only: bots that sleep side by side all take theirs down at the same moment.

### Which Bed

Of the beds it has seen or remembers it goes to these in turn, without those it sees somebody in:

1. the bed it comes back at after a death,
2. a bed it put down itself, and for itself,
3. the nearest of the others,
4. one that somebody has put there since the bot was last there,
5. those that are somebody's: a villager's, most likely, within 16 blocks of a villager or 32 of a village bell, seen or remembered,
   and one it put down for a player or saw a player lie in.

With none but the last two near, the one it carries comes first, and then its own farther off. When it does go to such a bed, it says
whose it is.

When it can't get to one, or somebody lies in it by the time it is there, it tries the next, of those near three at most. What goes
for every bed, such as monsters nearby, ends it. Which bed it put down itself is known with world memory on, and with the
good-neighbor rules on.

### Taking It Along

A bed takes nobody before nightfall, or by day in a thunderstorm with rain. Asked for in the last two minutes before dusk,
`!goToBed` walks to the bed, or to the spot for the one it carries, and waits there for the night. With neither a bed nor
a spot it says so at once. Earlier it says how long it is until dusk.

**What keeps it awake is said as the game says it:** "You may not rest now; there are monsters nearby", "This bed is occupied",
"You may not rest now; the bed is too far away". The bot gets into a bed only from where it sees it, so it walks round a wall.
And when the server says nothing at all to the click, as a Bedrock one does now and then, it clicks once more.

**The bed it slept in comes along.** Once it is morning the bot takes down the bed it got out of and puts it in its bag, so
that it has one wherever the next night finds it. It doesn't when:

- it carries a bed already, so a bot with two can leave one where it lives,
- the bed is somebody else's, or the bot put it there for a player: with `protect_builds` on, only a bed the bot put down
  itself, and for itself, comes along. With that rule off, any bed it slept in does,
- its bag is full, or the bed is in a protected area.

A bed it put down and was called away from it takes down when it has nothing to do: from within 16 blocks once it goes to bed no more
that night, and in the morning from within 48.

**A night that isn't skipped.** That takes everybody in the world lying in a bed. When the bot has lain in one for 45 seconds and
the night goes on, somebody is up, and a bed in the open is no place to wait for morning: it gets up and shuts itself in. In a
closed room it stays in bed, and so it does beside a player who told it to sleep.

Afterwards it says who was up, as far as a player can know: "Not in bed: Tess." It goes by the list of who is in the world, by
whom it sees in a bed, and by the game's own count as people lie down: "1/3 players sleeping".

A bed holds the respawn point only while it stands, so after that the bot comes back at the world's spawn when it dies,
and is told so.

## After a Death

Once the bot is back in the world, whoever decides what comes next (the Brain, or the one model of a bot without a
Brain) is told what happened ([agent-system.md](agent-system.md#what-wakes-the-brain-unasked)). With `death_recovery`
on, that message says what the bot lost, where it lies, what fetching it takes, and what the bot has now:

> What you lost: 1 iron_pickaxe, 34 cobblestone, 3 bread. It was dropped at 40, 60, 0 (overworld).
> It is 41 blocks away, about 30 s on foot, and lies there for 4 min 50 s more, so there is time.
> You have nothing on you. Health 20, food 20. It is day.

These are facts, and the model decides. What speaks against going is worked out in code and said there too, so that no model
has to think of it before it walks an empty-handed bot back to the zombies that killed it:

> It is 24 blocks away, about 20 s on foot, and lies there for 4 min 50 s more. It is night, you died there to a mob (zombie), and you carry nothing to fight with.

| What speaks against it | Told from |
|---|---|
| Nothing was dropped: the bag was empty, or the world keeps it | The bag just before the death, against the one the bot came back with |
| It died there on its way back to what it had lost before | Its last death |
| They lie in another dimension | Where it died, and where it is |
| They will be gone before it could be there with 30 seconds to spare. Drops last 5 minutes | The clock, and the way at 1.6 blocks a second in a straight line, which is what bots make of it over real ground |
| It is night, and a mob killed it there | The death message, and the time of day |
| It is night, and it holds nothing to fight with, whatever killed it | Its bag |
| It died twice within 16 blocks of there in 10 minutes | Its last deaths |

Of a pile with nothing in it but what lies about everywhere (dirt, stone, wood, leaves, flowers, seeds and the like), it
says that nothing in it is hard to get again. A name it doesn't know counts as worth the way.

Of several deaths in a row, the one that took the most is the one told of. The words are all it does: it starts no walk
by itself.

**On the way.** When there is something worth the way and nothing speaks against it, each request to a model ends with how
that stands, until the bot is there or the time is up:

> The things you lost lie 48 blocks north, at 40, 60, 0, your bed among them: about 30 s on foot, and they lie there for 3 min 40 s more.

In another dimension nothing is said of them, and the bot isn't on its way.

When they would be gone before it gets there, that is what the line says, and once they are, a bot that was on its way
reads so for a minute. The word about a missing bed ([At Nightfall](#at-nightfall)) waits while the bot is on its way: that is right after it was
told, as long as it gets nearer, and for a minute at the spot.

**The bed it comes back at.** The bot remembers the last bed it slept in, or set its respawn point with, for each world,
over restarts. When it comes back somewhere else after a death, it is told so: the bed is gone or something is in the
way, and it needs to sleep in one again.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `nights` | `true` | `!shelter`, for `!goToBed` the bot's own bed first and a carried one, the bot's own bed taken along in the morning, and what happens [at nightfall](#at-nightfall). With a Brain that has a job or a goal, one request a night |
| `sleep_by_itself` | `true` | [To bed by itself](#to-bed-by-itself) as the night falls. Needs `nights`. No request |
| `death_recovery` | `true` | Says after a death what was lost, what fetching it takes and what speaks against it. No request of its own |

## Is It Fair?

Everything here is what a player would know: what was in the bag, where they stood, what the death screen said, the time
of day and where they sleep. A shelter is dug through what the bot has looked at, and the light a mob needs to come up is
judged by the sky and the lamps it has seen, not by light levels. The drops themselves are never looked up: that they are
still there is worked out from the clock.

## For Developers

| File | What it holds |
|---|---|
| `src/agent/nights/install.js` | The commands, the mode, the word at dusk and the one about a bed, and the way out before a walk |
| `src/agent/nights/dusk.js` | When the night is told of and when the bot acts, and the words: plain code, no game |
| `src/agent/nights/bedtime.js` | When a bot with a bed goes to it by itself: plain code, no game |
| `src/agent/nights/morning.js` | When the Brain is told that the night is over: plain code, no game |
| `src/agent/nights/plan.js` | The three ways to shelter, over what is known of the cells around: plain code, no game |
| `src/agent/nights/shelter.js` | Making a shelter, staying in it, and getting out |
| `src/agent/nights/outside.js` | What is known to wait outside, seen or heard: plain code, no game |
| `src/agent/nights/hands.js` | The small moves: standing at an edge, one block dug, one set down right beside the bot |
| `src/agent/nights/cells.js` | What a block is to a shelter, what one is closed with, and what a closed room is |
| `src/agent/nights/bed.js` | A carried bed put down and picked up, and the bed it slept in taken along |
| `src/agent/nights/lying.js` | Gets the bot up from a bed in the open when the night isn't skipped |
| `src/agent/nights/meal.js` | What a hurt bot eats while it is shut in or waits by its bed |
| `src/agent/nights/company.js` | Who is in bed and who is not, as far as a player knows, and what its nights showed: whether it does any good that the bot lies down. Plain code |
| `src/agent/nights/beds.js` | What the bot knows of beds: whose each is, which it would sleep in, and the one it has for tonight. It answers the `BED_CHOICE` slot (`src/agent/library/points.js`) |
| `src/agent/nights/own_bed.js` | Which bed comes first, and a bed in words: plain code, no game |
| `src/agent/death_recovery/install.js` | Watches the bag, the deaths and the bed, and answers `AFTER_DEATH`, `RESPAWN_BED`, `RECENT_DEATHS` and `LOST_THINGS` |
| `src/agent/death_recovery/decide.js` | What fetching it takes and what speaks against it, in words: plain code, no game |
| `src/agent/death_recovery/trip.js` | The way back to what was lost: whether the bot is on it, and the line about it: plain code, no game |
| `src/agent/death_recovery/killer.js` | Which mob a death message names, on either edition |
| `src/agent/library/night.js` | Whether it is night, and for how long |

Tests: `tests/nights/*.test.js`, `tests/death_recovery/*.test.js`, and live on both editions `tests/live/night_scenarios.js`
(shelters and mornings), `tests/live/bed_scenarios.js` (beds, who is in one, and what is said after a death) and
`tests/live/bedtime_scenarios.js` (to bed by itself). `tests/live/crew_scenarios.js` has two bots get through the nights together.
