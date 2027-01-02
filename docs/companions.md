# Companions and helpers

What makes a bot more than its last instruction: who it is, whom it listens to, the people it knows, what it remembers of its days and what it feels like doing.

`agent_mode` in `settings.js` says what kind of bot you have:

| Mode | What it is |
| :--- | :--- |
| `"companion"` (default) | A player with a life of its own. It talks in its own voice and does what you ask first |
| `"helper"` | Does what it is asked, at once and in few words, and starts nothing by itself |
| `false` (empty on the MindServer page) | Neither, as in Mindcraft-CE |

A [profile](profiles.md) can name its own `agent_mode`, so one bot can be a helper among companions.

This, the character below and every feature on this page can be [changed while the bot plays](running.md#changing-settings-while-a-bot-plays). A book or a diary that is switched off is kept, and goes on when it is switched on again. On the MindServer page `agent_mode` is in the head of the [section Companion](mindserver-page.md#a-bots-settings), where `false` is called neither.

## Who the bot is

Three optional keys of a profile give the bot a character:

```json title="gruff.json"
{
  "name": "gruff",
  "model": "andy/auto/mindcraft",
  "personality": "A gruff old miner who loves copper and distrusts horses.",
  "speech_examples": ["Hrm. Copper again.", "Mind the lava, will you."],
  "chattiness": "quiet"
}
```

`chattiness` is `quiet`, `normal` or `chatty`. A helper is quiet unless its profile says otherwise. The models that speak for the bot are told all of this: the Brain, the RP voice and a single agent. The Task, which only acts, is not. What the bot reports stays exact whatever its character.

### What it likes

`likes` is a short list of what the bot enjoys doing:

```json
"likes": ["mining", "scouting"]
```

The kinds it knows are `scouting`, `animals`, `mining`, `building`, `cooking`, `farming`, `fishing`, `woodcutting`, `fighting`, `trading` and `crafting`. Words of your own work too, when they are in what is to be done ("bees"). It decides two things:

- **Which part of a [shared project](shared-projects.md) it takes** when several are open.
- **Which ideas it gets** for [its free time](#what-it-does-with-free-time) and [its own time](#time-of-its-own).

Without `likes` nothing is preferred, and only the personality shows in what it picks.

## Whom it listens to

In open chat the bot works out whom each line is for, without asking a model (`addressing`, on by default):

1. **A name decides.** "Bob, come here" and "thanks bob" are for Bob. "Give Bob some iron" only speaks of him. "Hi everyone" and "come here guys" are for everyone; "everyone knows that" is not.
2. **Then who was talking with whom.** After you two have spoken, what you say next is for the bot. After two players have, it may not be.
3. **Then who is nearest.** Several bots tell each other, through the MindServer, how lately each spoke with you and how
   near it sees you. The one you spoke with last answers, or else the nearest, so you hear one of them and not two or none. "Andy" with an `Andy_1` and an `Andy_2` about is settled between those two the same way.

What is said to others is overheard: the bot knows of it for five minutes, and does not answer. Where it can't tell, the bot answers only if it has something to add, and a `quiet` one stays out of it. A whisper (`/msg <bot>`) is always for the bot.

> [!TIP]
> With several bots you no longer need to whisper to each. Call one by name, or walk up to it.

## Short orders

In [Brain mode](agent-system.md#brain-task-and-rp) the Brain plans and a Task model does the work. For "come here" that is three or four requests and a wait. With `quick_actions` (on by default) the Brain carries out a short order itself, in the same reply it answers with: one to four of the bot's own commands, in order.

It can come or go to a person or a known place, follow, stay, move away, go to bed, take shelter, eat, equip, drop, hand over or bring an item, and put its things away. Anything that takes looking, choosing or gathering still goes to the Task.

- **A job under way** stops for it. When the order is done, the Brain is asked whether to take the job up again.
- **A job given meanwhile** begins once the order is done, well or not, without asking again. Of two, the later one begins, and the Brain reads which that replaces. One given while the bot sleeps or sits in a shelter at a short order begins at once, and so does one given during a stay or a timed follow of more than half a minute.
- **When the order ends early,** because the bot is stopped, dies or is restarted, the Brain reads both what the order had cut short and what was to come after it.
- **When a step fails,** the rest is left and the Brain is told why. When all goes well nothing more is asked.
- **A helper stops to listen.** When something said to it sounds like an order, it halts the job it is on at once, before the Brain has read a word. A fight, a flight from danger and a short order already under way go on. If the Brain leaves the job be, the job goes on from there, so a wrong guess costs a moment and not the job. A companion works on while the Brain thinks.
- **Following** goes on until something else is asked. Handing you a thing on the way doesn't end it, also when both are asked for at once. An order that takes the bot elsewhere, such as going to bed, does.

## A helper and its lead

Two bots play together best when one of them leads. A helper's profile names that bot as its `lead`:

```json title="tess.json"
{
  "name": "tess",
  "model": "andy/auto/mindcraft",
  "agent_mode": "helper",
  "lead": "andy"
}
```

Both need [Brain mode](agent-system.md#brain-task-and-rp). The lead needs no setting: once its helper is in the game, its Brain has the tool `tell`.

- **What the lead tells its helper** wakes the helper's Brain, as a player's word does. It counts as asked for, and a player's word goes first.
- **A line in open chat** that calls the helper by name, or everyone, reaches it as well ("Tess, come here").
- **What the helper answers** is a note that the lead's Brain reads with the next thing it is told. It wakes nobody, so the two can't keep each other talking all night.

**An order stays with the helper until it is done.** The lead's Brain says whether what it tells is something to do; of a line in chat it is told from the words. An order becomes a goal of the helper's, so its Brain reads it with every request and is asked about it while nothing is under way. A newer order leaves the older ones standing, and each job is for the order it was given for. An order the helper carries out at once in its answer ("come here") is done when all of that answer is, with no model asked again. When one is done or given up, the lead gets a note: "Done: get 3 wool", or "Not done, and given up: get 3 wool", with what stood in the way. A `stop` from the lead takes its orders back.

**A follow goes on after it was lost.** A helper that follows its lead and loses sight of it goes on following once the lead is in view again. When the lead tells that it is within 128 blocks, the helper walks there first: after half a minute, and then ever more rarely, up to every ten minutes, if it doesn't get there. What its Brain does about it goes first. A stop ends this, and so does anything else the helper is set to at someone's word. Meanwhile both read of it: "Tess, your helper: lost sight of you 5 min ago, 92 blocks north."

**When its lead goes to rest, so does the helper.** A bot doesn't leave what someone asked of it for the night, so a helper that followed its lead stood beside the bed until the morning, and no night is skipped with somebody up. Once its lead is in bed or shut in a shelter, the helper sees to [its own night](nights-and-deaths.md) as if nobody had asked anything of it: to bed by itself with `sleep_by_itself`, or else into a shelter. In the morning it goes on with what it was at. What a player asked for it still doesn't leave.

**With nothing to do it says so.** After three minutes with no work under way and no goal to come, the helper tells its lead "I have nothing to do." When nothing comes of it, it says so again after six minutes, then twelve, and at last once an hour. It is a note like its answers, so no model is asked and nobody is woken. Work given to it starts that over.

**Each knows how the other is.** The lead's Brain reads one line for each helper with every request, and the helper's one for its lead:

> Tess, your helper: nothing to do for 58 min, 92 blocks north, no bed, no pickaxe, no weapon. Last order: "get 3 wool", done 58 min ago.

It is what the other would say if asked: what it is at and since when, where it is, whether it is in bed or shut in a shelter, and of a helper whether it is badly hurt, whether it has no bed, pickaxe, weapon or food, and how its orders stand. Each bot tells this of itself. When the last word from it is more than a minute and a half old the line says how old, and after ten minutes there is no line.

None of it goes through the game's chat. With `chat_bot_messages` (on by default) it is shown there, as `(To tess) get 3 wool`, but not by a bot that a player told to be quiet.

A bot can have several helpers. It can't be the helper of its own helper: of two that name each other the second is refused, and its log says so.

Tests: `tests/teamwork/*.test.js`, and `tests/live/team_scenarios.js`, where a whole bot leads another.

## Standing up for people

A companion or a helper that sees a mob go for a player takes it on (`defend_friends`, on by default). It does so for any
player in view, the bot's own kind too, up to 14 blocks from where it stands.

No game says whom a mob is after, so the bot goes by what anyone watching would: a mob with its arms or its bow up that
looks at the player and is at hand or coming nearer, one that swings at them, or one at hand as they flash red. A mob that looks at the bot has
come for the bot.

The fight is [the one it has for itself](threat-reflexes.md#the-fight), with the same limits:

- **Only what it can win.** Bare hands take on one zombie, a sword three. The mobs round the player count, whoever they are after.
  Under half health, or too hungry to run, it stays out.
- **What comes for the bot goes first.**
- **Never** another player, a creeper (that has [its own answer](threat-reflexes.md)), a mob that is [someone's](good-neighbor.md#players-and-animals),
  or a mob that keeps the peace until it is hit, such as a zombified piglin or an enderman: that quarrel is the player's own.
- **Your orders hold.** One of "flee from" or "ignore" some mob goes for these fights as well. One to fight a mob "however
  many come" is about the bot's own fights, and doesn't send it into a crowd for someone else.

The bot sees no farther than usual: a player behind a wall, or behind its back, gets no help. It needs `threat_reflexes`, and
the mode `self_defense` on.

## The people it knows

A companion gets to know who it plays with (`people`, on by default; a helper keeps no such book). For each person it keeps:

- **What they did**, as it saw it: things they tossed to it that it picked up, blows, and being killed by them.
- **How long it has known them**, counted in days they met.
- **What it noted**: a few short facts, such as what they are building.

From the first two it works out what someone is to it, from "someone who treats you badly" to "a close friend". Old deeds weigh less and less: a blow is half forgotten in three days, a gift in two months. Nothing else moves it, so a model can't talk itself into a grudge.

Whoever is near, or spoke with the bot in the last ten minutes, is told to the model with this. It shows in how the bot talks. It never changes what the bot may take, break or enter: that stays with the [good-neighbor rules](good-neighbor.md) and [whose each chest is](chest-sorting.md).

The book is `bots/<name>/people.json`, one for all worlds.

## Its diary

A companion remembers its days (`diary`, on by default; a helper keeps none):

1. **As it happens,** code notes what the bot did: jobs finished or given up, goals reached, deaths, and what was said. This costs no model calls.
2. **At the next dawn** of the game's day, one request to a model (`rp_model`, or the main one) writes the day up in the bot's voice, in one to three sentences. People met and what they gave count too. A day with little in it is left to go on into the next. Where the clock stands still, 40 minutes do for a day.
3. **From then on** the entry comes to mind when the bot is near where it happened, or with someone it happened with. The bot can also look in it ("have we been here before?") and is told where that was, by the name it knows the place by.

The same request says how each person spoke to the bot that day, and a fact worth keeping about them, which goes to [the people it knows](#the-people-it-knows). It may also leave an idea for something to do some day.

Only what code saw is told as done by the bot. What someone says they did stays theirs. An entry's people and place are taken from the day itself, never from what the model wrote.

There is a diary for each world, all dimensions together, in `bots/<name>/diary/`: `diary.json`, and `diary.md` for you to read. Delete the folder and the bot has forgotten.

## What it does with free time

A companion in [Brain mode](agent-system.md#brain-task-and-rp) finds something to do when nobody asks anything of it (`wishes`, on by default). After two minutes with no job, no open goal and no talk, its Brain is given a few ideas:

- **People:** someone is here; see what they are up to.
- **Its diary:** an idea it had, or a job it could not finish.
- **Its world:** a place it was told of and has never seen, a home it hasn't got, ground it doesn't know.
- **Other bots** near it, to talk with.
- **What it likes,** when its profile has [`likes`](#what-it-likes).

It picks one, makes it a goal, says something, or lets the moment pass. What it needs comes first: food, a bed, nightfall and a full bag are [told to it anyway](brain.md). What it does is its own idea, so it leaves alone what [isn't its own to touch](good-neighbor.md) unless you ask.

While nothing comes of it the wait doubles, up to twenty minutes. It starts over when the bot is given a job or someone speaks, and not for a fight or an item it picks up. With no player on the server it is half an hour. After you tell it to stop, it has no wishes until someone asks for something again.

A profile's `initiative` sets the pace:

| `initiative` | First after | At most every | With nobody on the server |
| :--- | :--- | :--- | :--- |
| `"low"` | 5 minutes | 60 minutes | Never |
| `"normal"` (default) | 2 minutes | 20 minutes | 30 minutes |
| `"high"` | 45 seconds | 10 minutes | 10 minutes |

> [!IMPORTANT]
> Each wish is a request to the Brain's model, and a job it starts takes more. Set a [`usage_budget`](agent-system.md#optional-decisions-and-usage), or `wishes: false`, if you leave a bot alone on a paid model.

## Time of its own

A bot with a big goal would work at it for days on end. After 40 minutes of work, a companion in Brain mode gets one turn at something it likes, about ten minutes and near where it is, and then goes back to its goals. It happens only when all of this holds:

- **Nobody waits for it.** No player who asked for one of its goals is in the game, a goal given from the [MindServer page](mindserver-page.md) is an hour old, the last job wasn't a player's, and nobody has spoken to it for ten minutes.
- **All is well.** It is day, the bot is healthy and fed, and no monster is near.

It is told as a job ends, in the request that is made then anyway. `own_time_minutes` sets how much work comes first, and `0` turns it off. A helper has none.
