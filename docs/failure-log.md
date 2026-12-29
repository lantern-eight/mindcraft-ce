# The Failure Log

What does the bot fail at most, and which failures stop it from doing what it was asked? The failure log counts them
over the bot's whole life, for the person who runs it. No model is told of it, and it asks none.

It is **on by default**. To keep no count, in `settings.js`:

```javascript
"failure_log": false,
```

## Reading It

```sh
npm run failures
npm run failures -- --bot=Andy --top=10
```

```text
What Andy, Bea failed at:

Jobs ended  Times  Tool             What          Code     Last
         4     17  craftRecipe      iron_pickaxe  failed   2026-05-02
    You do not have the resources to craft a iron_pickaxe. It requires: iron_ingot: 3, stick: 2. You are missing: 3 iron_ingot.
         1     40  goToCoordinates  coordinates   failed   2026-05-03
    Path not found, but attempting to navigate anyway using destructive movements.
```

It ranks the failures of every bot in `bots/` together: those that ended the most jobs first, then the most frequent.
The line under each is what the tool said the last time.

## What Is Counted

- **A tool call that failed or was refused,** grouped by the tool, the failure's code and what it was about: the item,
  block or mob the call names. A place counts as "coordinates" or "a saved place" and a player as "a player", so
  failing to reach ten spots is one line and not ten.
- **A job that ended blocked or ran out of steps** counts for the last failure in it. A single agent has no jobs: there
  it is work it ended itself for getting nowhere ([when that is](agent-system.md#when-a-job-gets-nowhere)). A job that
  ended with no failed tool behind it is counted under `job`.
- **Not counted:** calls that were cancelled, that were turned away for a full tool budget, or that you skipped or answered
  yourself with [a pause before each tool](mindserver-page.md#looking-at-each-tool-call-before-it-is-made). Nor is a
  job that a usage limit paused.
- **On text commands** (`use_function_calling: false`) only the bot's actions are seen, by name and without what they
  were about, and no jobs.

The counts are in `bots/<name>/failures.json`, at most 300 lines a bot; what ended the fewest jobs goes first, then
what happened least, then what was seen longest ago. The words a tool said are kept with them, and may name a
player or a place. Delete the file to start again.

## Code Layout

| File | What it does |
|---|---|
| `src/agent/failure_log/index.js` | The module: hears how tool calls and jobs ended, and keeps the file |
| `src/agent/failure_log/failures.js` | The groups, their counts, the ranking and the table. Plain code |
| `src/agent/failure_log/print.js` | `npm run failures` |

## Tests

`tests/failure_log/failure_log.test.js`: what is counted and for what, the file over a restart, and the ranking.
