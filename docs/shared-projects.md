# Shared Projects

Several bots asked for one house used to start several houses, or one job three times. With a shared project list they
split it: "white beds for all of us" becomes gather wool, get planks and find a village, and each part has one bot or
player on it at a time.

```js
"shared_projects": true,   // in settings.js or a profile
```

It is on by default and works in [Brain mode](agent-system.md#brain-task-and-rp), on both editions, with fair play on or
off. A bot that is alone in its world is told nothing of it and pays nothing for it.

## How It Goes

1. **Somebody asks.** "Ada and Ben, build us a house." Each is told that the other heard it too, and whichever Brain is first
   writes it down in parts. The other, a moment
   later, is told that it is on the list and gets that one: one request is one project, whoever hears it.
2. **Each takes a part.** The list gives a part to the first who asks for it and refuses the next. A part a bot has is
   one of its [goals](brain.md#goals), with its steps and notes, so a restart or a night in between doesn't end it.
3. **What can be counted is.** A part with an item and an amount ("9 white wool") fills up by itself and is ticked off when
   it is reached. The bot that writes the list works out both, or estimates. When it leaves them out of a part that seems
   to get or make something, or names an item the game doesn't have, it is asked once about all of them, and what it then
   sends is taken. On Bedrock that goes for old names such as `wool` too, which no bag holds: there it is `white_wool`. The
   page turns such a name down, and a part saved with one is no longer counted. A part with nothing to count ("build the
   roof") the bots tick off.
4. **A free bot is offered what is open,** one bot at a time, and the one that [likes](companions.md#what-it-likes) that
   kind of thing first.
5. **When all is done,** one bot tells whoever asked, once.

**With nobody asking,** bots that were each given the same big thing, "work toward diamond armor" say, would each go after it
alone. So when nothing is on the list and two or more of them have had goals of their own for a while, one reads what each is
after and is asked to put it on the list if it is one thing for all, the first steps first. Whether it is, is for its model to
say. The others are then told once that it is there, and that a goal of theirs for the same thing can go. The same goals are
asked about once. Helpers are left out of it.

Every request to a bot's Brain shows it the list in a few lines: its own part, what is open, who has the rest, and what
changed since it last looked.

```
Shared project list. Every bot reads it by itself, so say nothing in chat that is on it:
- "White beds", asked for by Sam: one for each of us
  - yours: #1 gather wool, 6 of 9 white wool
  - open: #3 find a village (you would like this one)
  - Ben has #2 get planks, 4 of 9 oak planks
New: Ben took #2 get planks.
```

A change on the list is no request to a model of its own. A bot is asked something only when it concerns that bot: it was
given a part, lost one, has nothing to do while one is open, or is after what may be on it, or belong there.

## When a Part Comes Open Again

| What happened | Its part is open again |
| :--- | :--- |
| The bot gave it back, or is stuck | At once. A bot that was stuck isn't offered it again before the others |
| The bot left the game | After 3 minutes. While no bot is there, as when the server is away, no time counts |
| The bot died | After 3 minutes, unless it is at work again by then |
| Its part got nowhere | After 20 minutes with nothing counted, no step of its plan done and no job for it finished |

The others see it once, with the next request each makes anyway. A part that came open again more than once says so for as long as it
is there: "#1 gather wool, 0 of 9 white wool (came open again 2 times)". Handing it to somebody else doesn't count, and a part whose words or amount are changed begins anew.

## People

A player can have a part like any bot:

- **"I'll get the wood"** gives you that part, and the bots leave it alone.
- **"I'm done"** closes it. **"You do it"** gives it back.

Plain English like this is understood without a model, before a bot can reach for the same part. Anything else you say about it
is for the bots, which can do the same for you. "Leave the roof to Sam" works too.

A player's part never runs out. After 20 quiet minutes one bot asks you once how it goes, and leaves it at that. Until then,
and after it, no bot asks about your part or offers to do it of its own accord: a line that does is cut off there before it
is said. Bring it up yourself, and they answer. The bots aren't told how far you are, since what you carry isn't counted.

## On the MindServer Page

**Projects**, over the bots' cards, shows the list of each world: every part, who has it and how much is there. You can
add a project or a part, change its words, amount or place, give it to somebody, free it, close it, or drop it. The bot
concerned is told. The section is there once two bots share a world, or a list has something on it.

## What Is Counted, and What It Knows

An amount is what is in the bags of all the bots in the world, and in the chests they may use as one of them last saw
them: each its own and everyone's, and with `share_chests` [each other's](chest-sorting.md#chests-of-bots-that-play-together).
A chest that two bots know counts once, and two parts of 150 stone need 300 between them. What a player carries isn't
counted, since no bot can see it.

**What was used stays counted.** Wool made into a bed, bread eaten, planks set up, iron smelted: they were there, so the part keeps them,
and a starter kit with a bed and food in it can be finished. They count for one part, a part of the bot's own first. What a bot threw
to a player counts as used once the player picks it up. What a death took, what was thrown away and what went into a chest no bot may
use are counted no more.

**What is taken along again counts once.** A bed put down for the night is used, and in the bag again in the morning. So the list keeps
where the things a part had were set up, and when a bot has one of those in its bag, whichever bot that is, it is no longer among the
used ones. That goes for a shelter's blocks, scaffolding and poured out water too, and holds over a restart. A full bucket counts as a
bucket as well. Where things stand is for the count alone: no bot and no page is told.

The list carries only what a bot knows or somebody said: words, an amount, a place somebody named. Where things lie is
never on it, with [fair play](fair-play.md) on or off.

> [!NOTE]
> What a bot used is known from its bag getting smaller with nothing thrown, put away or lost. A part that falls short of its amount all
> the same can be ticked off by the bot that has it, which then says where the items went.

## Handing Things Over

A person who is brought something sees it coming, stands still and picks it up. A bot is at work on something else and walks on, and
what was meant for it lands in the grass behind it. So a bot that hands something to another (`!givePlayer`, `!bringItem`) has it told:

- **The other one stands still,** from when the giver is within 24 blocks, and turns to it, or round until it sees it. What it was at
  goes on afterwards from where it was. A dig under way is finished first.
- **It picks up what is thrown,** and steps up to what lies out of its reach. What isn't in view it turns round for.
- **For 15 seconds at the most,** and half of any minute however much is brought. Not in danger (a hostile mob in view within 16 blocks, or just hurt), at a reflex of
  its own, in bed, shut in for the night, or with something of its own to hand over.

The giver reads what arrived: "Ben received 3 bread." or "Ben received 0 of 3 bread; 3 still on the ground near you."

A person is told nothing, and nothing changes for them. It is a module of its own, whether the bots share a project or not:
`hand_overs: false` turns it off.

## Which Bots Share One

- **One list for each world on a server.** The bots of one MindServer share it. They can run in one Mindcraft or join from
  elsewhere, as long as it is the same MindServer.
- **Bots started apart, each with a MindServer of its own,** have a list each, and don't see one another's. They talk in
  chat as before.
- **It is saved** in `bots/projects.lists/` and comes back when a bot joins with `load_memory` on. Without it, and with no
  other bot there, the list starts empty.
- **At most** 12 open projects, with 16 parts each.

## Testing

`tests/projects/*.test.js` need no server. `tests/live/project_scenarios.js` has three bots and a player on a real server, on
recorded replies: one request makes one project, no part has two owners, logs are counted over bags and a chest, the
player's part is left alone, and a third bot takes over from one that died and one that left. Hand-overs are
`tests/hand_overs/*.test.js`, and three steps of `tests/live/crew_scenarios.js`: a bot is brought bread as it walks off, as it digs, and with the bread lying out of its reach.

```bash
node tests/live/project_scenarios.js                     # needs MC_TEST_JAVA and MC_TEST_SERVER_JAR
node tests/live/project_scenarios.js --edition=bedrock   # needs Docker, for its server (docs/bedrock.md)
```

## Where It Lives

The MindServer holds the lists, since it does one thing at a time and so can settle who was first: `src/mindcraft/projects/`,
with `board.js` (the list and its rules), `counting.js` (how much there is for each part), `lists.js` (one for each world, kept and saved) and `people.js` (what a player's
words mean). The bot's end is `src/agent/projects/`: `install.js` (the module), `lines.js` (what the Brain reads),
`tools.js` (`shareProject` and `projectPart`), `amounts.js` (which parts are an amount of something), `used.js` (what the bot used of its things) and `manners.js` (what is
not asked of a player). The section of the page is `src/mindcraft/public/panels_projects.js`.

Hand-overs are `src/agent/hand_overs/`: `install.js` (the module, and what it tells another bot through the MindServer) and
`receiving.js` (what a bot does that is brought something).
