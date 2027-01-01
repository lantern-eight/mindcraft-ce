# Notes and goals

What a bot goes by beyond its last instruction: what you want it to know, and what it is working toward.

## Your notes for the bot

Write what the bot should always know in `.md` files, and it is part of the instructions of every model that decides or acts:

| Folder | Who reads it |
| :--- | :--- |
| `bots/notes/` | Every bot |
| `bots/notes/<server>/` | Every bot on that server. `<server>` is the `host` setting, or `<host>_<port>` for one port of it |
| `bots/<name>/notes/` | That bot |

```markdown title="bots/notes/play.example.org/rules.md"
- No griefing, and no taking from chests with a sign on them.
- /home takes you to your bed, /spawn to the middle of town.
- The farm north of the river belongs to everyone.
```

A change is read while the bot runs. Together the notes can be 6,000 characters long; more is left out, and the log says so. `owner_notes: false` turns them off.

> [!NOTE]
> Notes are instructions. Don't paste text from strangers into them.

## Goals

In [Brain mode](agent-system.md#brain-task-and-rp) a bot works toward goals, one job at a time. `goal_keeping` (on by default) gives the Brain a tool to work on them:

- **Steps.** A goal can be planned in steps, which are ticked off as they are done.
- **Notes.** What failed and why, or where something is: the latest ten stay with the goal.
- **Waiting.** A goal can be set aside until a player is on the server, an item is in the bag, it is day or night, some minutes have passed, or someone asks for it. Waiting costs no model calls. The Brain is told when it comes, or that it did not within an hour. Only a goal a player has to do with, or the lead of a [helper](companions.md#a-helper-and-its-lead), can wait to be asked for, since nobody would ask for another. When they put it off, it waits for as long as it takes, and is taken up again when the Brain sets it once more by its name. When the bot set it aside by itself, it comes back after an hour.
- **Closing.** A goal for a number of items is closed once the bot has them and no job is under way. What it wears counts.
- **Age.** From one day of the game (20 minutes) on, an open goal says when it was set and for how long nothing came of it: no step, no note, no more of its item. Each note says how old it is. A goal never ends by itself. When nothing came of one the bot set itself for three days of the game, the Brain is asked, once, whether it still wants it, and again only after as long. A goal a player or the bot's lead asked for, or that is a part of a shared project, is not asked about.
- **What is done** is read out for one day of the game, or until the bot dies: after that it no longer says what the bot has.

A goal that is neither done nor waiting is brought up again when no job works on it; see [what wakes the Brain unasked](agent-system.md#what-wakes-the-brain-unasked). Goals are saved, and restored with `load_memory`.

With several bots in a world, a goal can be the bot's part of a [shared project](shared-projects.md). Finishing one finishes the other.

## Looking things up

The Brain hands out jobs, but for a [short order](companions.md#short-orders), and a job is as good as its briefing. With `brain_lookups` (on by default) it can ask first what the bot remembers (`recall`), its places, chests and furnaces, its [building plans](building-plans.md), [what was said before](past-talk.md), what an item takes to craft, and the wiki. These are the bot's own [commands](commands.md), with the same answers and the same limits, and one that `blocked_actions` names is left out. After six replies in one turn it has to decide.

## How things stand

With `situation` (on by default) each request on native tools ends with what is worth acting on, in a line each:

- the bag is full or nearly full,
- there is little or no food left, or only raw chicken, which feeds and can make the bot ill, and with none of the rest, where
  the bot remembers some: in the chests it may take from, and ripe in a field it may pick,
- it has no pickaxe or nothing to fight with, and whether its wood and stone are enough for one,
- night falls within three minutes, or how long it still lasts,
- tools that are about to break,
- how far home is, when it is more than 32 blocks off in the Overworld: a place saved as `home` or `base` (`!rememberHere`,
  `!namePlace`), or else [where its own chest, furnace and bed stand](world-memory.md#home).

With `nights` on, each is also told of [the bed it has for the night](nights-and-deaths.md#the-bed-for-tonight) once that is near. And
a bot that decides for itself what comes next is told by day, until it has one, that it [has no bed](nights-and-deaths.md#at-nightfall).

When none of it is so, nothing is said. The lines are sent for that request alone and are never kept in the conversation.

## In passing

What happens or comes into view while the bot is busy is told once, under whatever its models read next: a furnace that is done, a tool that broke, a safety mode that is on again, a place that is not as it [remembers](world-memory.md) it, and [what a player would remark on](world-memory.md#what-comes-into-view): a village, a vein of ore, a way into a cave ("You came across 12 iron_ore at 31, 52, -7: 14 blocks north, below"). It wakes nobody. The Task reads it under the result of a tool and the Brain under its next message, so each hears of it once, whichever asks first, and it stays in the conversation.

`notes_per_call` (5) is how many lines of what it noticed each is told at a time, the rarest and nearest first. What there is no room for is named in one more line, and `!recall` has it. `0` leaves all of it out but what has happened: the furnace, the tool and the safety mode.
