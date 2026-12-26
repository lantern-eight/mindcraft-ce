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
it is empty.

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
  and all times are from the first start.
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

## Tests

`tests/run_log/activity.test.js`, `alarms.test.js` and `run_log.test.js`: what each second counts as, each alarm raised
and cleared, and the events a run leaves. `scorecard.test.js`: the numbers, the page and the command, from small traces.
