# Run Reports

You leave a bot playing for a few hours and come back. How far did it get, what did it spend the time on, and what
killed it? The run log writes that down as the bot plays, and the scorecard makes a page of it.

Both only watch. They change nothing the bot does, no model is told of them, and they cost no requests.

## The Run Log

It is **on by default**. To write none of it, in `settings.js`:

```javascript
"run_log": false,
```

It writes into the run's [training trace](training-traces.md), so `training` has to be on too, as it is by default.
With `training` off, only the alarms are left, in the console and on the page.

It looks at the bot once a second and records three things:

- **A sample every ten seconds:** where the bot is, its health, food, bag, the action under way, its job, what the
  session has cost, and what the ten seconds went on.
- **A black box for each death:** the half minute before it, second by second, and what the bot lost.
- **An alarm** when it is in trouble it does not get out of by itself.

### Where the Time Goes

Each second counts as one of these:

| Activity | When |
|---|---|
| `working` | An action is under way, such as digging, crafting or building, and the bot isn't walking |
| `walking` | It is getting somewhere |
| `thinking` | Nothing is under way but a request to a model |
| `hiding` | It is asleep, or making or keeping a shelter for the night |
| `danger` | It is fighting, fleeing, or getting out of water, lava or fire |
| `stuck` | A walk has stood in one place for ten seconds, or is getting itself unstuck |
| `idle` | Nothing is under way and nothing is being asked |
| `dead` | From a death to the respawn |

An action counts before a request does: a model asked while the bot digs is `working`.

### The Black Box

Each of the last 30 seconds has the bot's place, health, food and air, what it was doing, and up to six creatures within
16 blocks with how far off each was. One marked `unseen` was near the bot without the bot knowing: the server had sent it,
and [fair play](fair-play.md) had not let the bot see or hear it. That tells an ambush from a fight it chose.

What it lost is its bag just before the death less its bag a second after the respawn, so in a world that keeps the bag
it is empty. A run that ends before the bot is back can't tell, and says that it was not recorded.

### Alarms

| Alarm | Raised when | Over when |
|---|---|---|
| `trapped` | For ten minutes of trying it has not got more than 8 blocks from one spot, and at least 3 walks got nowhere or it was stuck for 5 minutes of it | It gets away, or dies |
| `death_loop` | It died 3 times in ten minutes | It has stayed alive for ten minutes |
| `locked_out` | Requests to the Brain, the Task or the single model failed at least 5 times in a row over at least 3 minutes, or a usage limit has held them back that long | A model answers again |
| `stalled` | It has a job or an open goal and has done nothing for ten minutes. A bot that a player stopped has not stalled | It does something |

An alarm is said once, in the console (`[alarm] Andy: trapped. …`), in the [live log](mindserver-page.md#activity)
on the page and in the trace, and once more when it is over. The bot is not told: an alarm is for you.

Mining in one place for an hour raises nothing, because no walk fails and the bot is not stuck.

## The Scorecard

```sh
npm run scorecard                              # the latest run of the bot that played last
npm run scorecard -- --bot=Andy --since=5h     # all that Andy played in the last five hours, as one play
npm run scorecard -- --since=5h                # each bot that played since then, side by side
npm run scorecard -- --bot=Andy --death=2      # the half minute before its second death
```

A part of the page:

```text
|  | Andy |
|---|---|
| Played | 3 h 58, 2 starts |
| First: Stone tools | 7 min |
| First: Bed | 1 h 43 |
| First: Iron | 44 min |
| Deaths | 3 (zombie 2, fall 1) |
| Jobs: done / blocked / paused / stopped | 16 / 5 / 0 / 4 |
| Cost | $0.90 |
| Time: Working | 38% |
| Time: Thinking | 21% |
| Alarms | trapped 1 |
```

Below that are each alarm, each death with its cause, its place and what it took, and the actions that took longest and
failed most.

- **Every start counts.** A bot that crashed or was restarted has a run for each start. With `--since` they are one play,
  and all times are from the first start. A run that was under way at that time is counted whole.
- **A milestone** is reached when the bot is first seen carrying the thing, so one that it was given counts too.
- **Cost** is what the provider said each request cost. Requests with no price are named beside it.
- **Older traces work too.** What only the run log writes, such as where the time went, is said to be missing.

| Option | What it does |
|---|---|
| `--bot=Andy,Bea` | These bots. Without it, all that played since `--since`, or the one that played last |
| `--since=5h` | From this long ago (`90m`, `5h`, `2d`) or from a time (`2026-01-31T18:00Z`) |
| `--run=<folder>,<folder>` | One play, by the folders of its runs under `training/`. A folder on its own, with no `--run=`, is a play of its own |
| `--minutes=240` | Only that much of each play, to compare plays of different lengths |
| `--world=<folder>` | The saved Java world it played in, for [the game's own counts](#the-games-own-counts) |
| `--death=3` | That death second by second, in place of the page |
| `--json`, `--out=<file>` | The numbers as JSON; into a file |
| `--root=<folder>` | Where the traces are, if not in `training/` |

### The Game's Own Counts

A Java server counts what each player does: blocks walked and mined, mobs killed, nights slept, advancements made. It
writes them into the world's folder when the world is saved, and `--world=` adds them to the page. They count what the
bot did, where the trace says what it asked for.

They are over the bot's whole time in that world, so they are left out of a page that shows only a part of a play. A
Bedrock server keeps no such counts.

## A Long Play

To see how far a bot gets by itself, leave it alone in a fresh survival world on a server of its own:

```sh
node tests/live/long_play.js --profile=my-profile.json --minutes=240 --usd=2
node tests/live/long_play.js --profile=my-profile.json --minutes=240 --edition=bedrock
```

It needs what the other live scripts need: Java 25 and a server jar (`MC_TEST_JAVA`, `MC_TEST_SERVER_JAR`), or Docker for
Bedrock ([AGENTS.md](../AGENTS.md), "Testing"). The bot is given a goal, a full set of diamond armor, and told that nobody
is there to ask. When it has had no job for a minute it is told to go on. The scorecard counts those as nudges.

**A hosted model is paid for, and a few hours add up.** The play ends once the bot has spent what `--usd=` says ($2 when not
given). It also ends when the bot has been out of the game for ten minutes, because its process failed too often to be
started again.

### Several Bots in One World

Give a profile for each, with commas between them. Each profile names its bot:

```sh
node tests/live/long_play.js --profile=cora.json,bram.json,juno.json --minutes=240 --usd=6
```

They are told of each other and that what one builds or stores is for all of them, and the goal is a set of diamond armor
each. `--usd=` is for all of them together, and the scorecard sets them side by side. When one has left the game for good the
others play on, and the play ends when all of them have. A profile's
[character](companions.md#who-the-bot-is) makes them different people.

They [share the chests](chest-sorting.md#chests-of-bots-that-play-together) they put down (`share_chests`, which is off elsewhere).
`{"share_chests": false}` in the file of `--settings=` leaves each of them its own.

Give each bot models whose [training rules](training-traces.md) are alike: what one says is in the other's traces.

### What It Leaves

Everything goes into a folder of the play's own under `server_data/plays/`, but for the traces, which are in `training/` as
always:

| In the folder | What it is |
|---|---|
| `scorecard.md`, `scorecard.json` | The scorecard, with the game's own counts on Java |
| `saves/0030/`, `saves/0060/`, … | The world (`world/`) and what each bot knew (`bots/<name>/`: its memory, notes and maps) every half hour |
| `world/`, `bots/` | The same, at the end |
| `play.json` | The play: its seed, limits and saves, each bot's goal, runs, nudges and cost, and why it ended |
| `agent.log`, `server.log` | What the bot and the server printed |

Ctrl-C ends a play early with all of that written, and so does a file named `stop` in its folder. To see its scorecard
again, or two plays side by side:

```sh
npm run scorecard -- server_data/plays/<one> server_data/plays/<another>
```

A bot begins a play knowing nothing. If your checkout has a bot of that name already, its folder is put away for as long
as the play lasts and put back after it. After a play that was killed outright it is still in the play's folder, in `bots-before/`.

### Going Back to Before Something Broke

Any save is a place to start again from. The bot is back where it was with what it carried and knew:

```sh
node tests/live/long_play.js --from=server_data/plays/<play>/saves/0090 --minutes=30
```

That is a play of its own, and the save stays as it is, so a fix can be tried on the same moment as often as you like.
`--from=` a play's folder goes on from its end.

A save is made without stopping the game. On Java it is the moment itself. A Bedrock server writes what happens some
seconds later, so there a save can be up to a minute old.

| Option | What it does |
|---|---|
| `--profile=<file>[,<file>]` | The bot's profile, or one for each bot. With `--from=`, those they had, when not given |
| `--minutes=60` | How long it plays. `none`: until you stop it. Its traces stop at 2000 MB for each start of a bot, unless `training.maxRunMb` in a `--settings=` file says more |
| `--usd=2` | What the play may spend. A request that comes back with no price counts as a cent, so give `--usd=none` for a model on your own computer |
| `--edition=java\|bedrock`, `--seed=2026` | The game and the world. The same seed is the same land, so plays can be compared |
| `--name=<bot>`, `--label=<text>` | For one bot: its name, if not the profile's, and what the scorecard calls the play |
| `--goal=<text>` | Another goal |
| `--nudge-after=60` | After how many seconds with no job it is told to go on. `0` never does |
| `--page=8391` | The port of the [MindServer page](mindserver-page.md), to watch the play on. Any free one, when not given |
| `--save-every=30` | Minutes between saves. `0` keeps only the end. A save is the whole world, some tens of megabytes |
| `--one-sleeper` | One bot in bed is enough for the night to be skipped. Without it everybody in the world has to lie in one. The world keeps it, so a play that goes on from a save has it too |
| `--settings=<file>` | A JSON object laid over `settings.js` for this play |
| `--rules=<file>` | [Training rules](training-traces.md) for its traces, asked before the ones in the settings |
| `--out=<folder>` | Another folder for the play |

## Code Layout

| File | What it does |
|---|---|
| `src/agent/run_log/install.js` | The module: looks at the bot once a second and writes the events |
| `src/agent/run_log/activity.js` | What a second is spent on. Plain code |
| `src/agent/run_log/black_box.js` | Keeps the last half minute. Plain code |
| `src/agent/run_log/alarms.js` | When an alarm is raised and when it is over, and the limits. Plain code |
| `src/agent/run_log/state.js` | How the bot stands, read from the bot |
| `src/agent/run_log/play.js` | Reads the traces of a play, a line at a time |
| `src/agent/run_log/scorecard.js` | The numbers, from what was read. Plain code |
| `src/agent/run_log/game_stats.js` | The game's own counts, from a saved Java world |
| `src/agent/run_log/page.js` | The page, from the numbers. Plain code |
| `src/agent/run_log/print.js` | `npm run scorecard` |
| `tests/live/long_play.js` | A long play |
| `tests/helpers/long_play.js` | Its folder, what it spent and when to nudge. Plain code |
| `tests/helpers/play_world.js` | Its world on either edition: started, saved as it is played in, and started from a save |

## Tests

`tests/run_log/activity.test.js`, `alarms.test.js` and `run_log.test.js`: what each second counts as, each alarm raised
and cleared, and the events a run leaves. `scorecard.test.js`: the numbers, the page and the command, from small traces.
`tests/long_play.test.js`: the folder of a long play, its saves and its counts.

Live, on either edition and without a model: `tests/live/run_log_scenarios.js` plays a job and three deaths and reads them
back from the trace, and `tests/live/play_world_scenarios.js` saves a world while a bot plays in it and starts again from it.
