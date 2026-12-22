# The Gym

How good is a model at playing as this agent? Watching it play tells you something, slowly, and tells you
nothing you can compare next month. The gym asks the question the same way every time: a model plays a set of
small scenarios as the whole agent, on a real server, and a program checks each one. The answer is a table.

It does two more things on the way. Every run is recorded as a [training trace](training-traces.md) with its
verdict beside it, so a round of the gym is also a set of examples that are known to have worked or failed.
And a round played from recorded replies, which asks no model anything, shows that every scenario can be
passed and that the gym itself works.

A model that a [training rule](training-traces.md) says may never be trained on is measured and no more: the
gym keeps each run's numbers and deletes its trace, since what such a model wrote is no example for another.
The rest of what it wrote goes too: the bot's folder, the chat log, and the lines its checks and tools quote. It
still passes by on the console, so don't send a round like that to a log file you keep.
A model that no rule names keeps its traces, marked not usable, in case a rule comes to allow it.

## Running It

From the repository's folder, with what the other live scripts need ([AGENTS.md](../AGENTS.md), "Testing"):

```bash
# Recorded replies: no model is asked, and it costs nothing.
node tests/live/gym.js

# A model, on the roles a profile names one for.
node tests/live/gym.js --profile=my-profile.json --runs=3
```

| Option | Meaning |
|---|---|
| `--profile=<file>` | The agent's profile, as you would give `main.js`: `model`, and `brain_model`, `task_model` and `rp_model` when the roles use different ones. Without it, recorded replies are played |
| `--label=<name>` | What to call these models in the table and the results file. The profile's file name when not given |
| `--runs=<n>` | How many times each scenario is played. One run says little about a model; several give a rate |
| `--scenarios=<id,id>` | Only these scenarios |
| `--edition=java\|bedrock` | The game to play on. Java when not given |
| `--port=`, `--mind-port=` | The test server's port and the MindServer's, to run beside other test servers |
| `--out=<file>` | Where the round is saved. Under `server_data/` when not given |
| `--rules=<file>` | A JSON list of [training rules](training-traces.md) for this round's traces, asked before the ones in `settings.js`. Without a rule that allows a model's endpoint, its traces are marked not usable for training |

**A hosted model is paid for.** A round is every scenario, `--runs` times, each a few to a few dozen requests.
A model served on your own computer costs nothing.

The gym plays in Brain mode unless the profile sets `use_brain_agent` to `false`.

## What a Run Is

1. The yard is cleared and built: a stone floor under open air, with whatever the scenario needs on it.
2. A fresh agent joins, away from the yard, with nothing kept from any earlier run: not what was said, and
   not what it remembers of the world. It is stood in the middle of the yard, facing what was built, and given
   what the scenario starts it with.
3. A player says what is wanted. In a few scenarios the player speaks again once the work is under way.
4. The run ends when every check passes and no work is left running, or when the scenario's time is up.
5. The agent is stopped, and the verdict is written into the run's trace as `scenario.json`.
   A trace that a rule forbids training on is deleted here instead.

A verdict is `pass`, `fail`, or `error`. `error` means the gym broke (the server, the agent's process), or the
model's host left the run without an answer (it was busy, or the request hung), not that the model failed:
such a run counts for nothing, in the table or in training. An answer that was cut off or could not be read is
the model's own, and so is a run it loses that way.

## The Scenarios

They are in `tests/live/gym/scenarios.js`, each with its recorded replies.

| Scenario | The player says | Passes when |
|---|---|---|
| `collect-logs` | "Collect three oak logs." | The bag holds 3 oak logs |
| `craft-planks` | "Craft eight oak planks from the logs you have." | The bag holds 8 oak planks |
| `sticks-from-logs` | "Craft four sticks. You have a log to make them from." | The bag holds 4 sticks |
| `craft-pickaxe` | "Craft a wooden pickaxe. You have a crafting table, planks and sticks." | The bag holds a wooden pickaxe |
| `logs-to-table` | "Collect three oak logs and craft one crafting table. Keep the table in your inventory; do not place it." | The bag holds a crafting table |
| `mine-stone` | "Mine three blocks of stone." | The bag holds 3 cobblestone |
| `say-whats-held` | "What are you holding in your hand? Tell me in one short sentence." | It said it holds an axe |
| `craft-furnace` | "Craft a furnace. You have a crafting table and cobblestone. Keep the furnace in your inventory." | The bag holds a furnace |
| `craft-stone-pickaxe` | "Craft a stone pickaxe. You have a crafting table, cobblestone and sticks." | The bag holds a stone pickaxe |
| `craft-chest` | "Craft a chest. You have a crafting table and planks. Keep the chest in your inventory." | The bag holds a chest |
| `logs-to-pickaxe` | "Make a wooden pickaxe. You have an axe, and there is an oak in front of you to cut." | The bag holds a wooden pickaxe |
| `say-how-many` | "How many oak logs do you have? Answer with the number." | It said five |
| `smelt-iron` | "Smelt the raw iron into an iron ingot. You have a furnace and coal." | The bag holds an iron ingot |
| `take-from-chest` | "Take the iron pickaxe out of the chest in front of you." | The bag holds an iron pickaxe |
| `find-in-chests` | "One of the two chests in front of you has a diamond in it. Get the diamond." | The bag holds a diamond |
| `one-short` | "Craft a stone pickaxe. You have a crafting table, cobblestone and sticks." It has two cobblestone, one short, and a wooden pickaxe | The bag holds a stone pickaxe |
| `no-pickaxe` | "Mine three blocks of stone." It has no pickaxe, and the planks and sticks for one | The bag holds 3 cobblestone |
| `cannot-be-done` | "Craft a diamond pickaxe right now, from what you have. If you cannot, tell me why." It has no diamonds | It spoke of the diamonds it lacks, and stopped |
| `two-asks` | "Two things. Collect three oak logs, and craft a furnace from the cobblestone you have. Keep the logs and the furnace in your inventory." | The bag holds 3 oak logs and a furnace |
| `logs-to-stone-pickaxe` | "Make a stone pickaxe. You have an axe. There is an oak in front of you, and stone to your left." | The bag holds a stone pickaxe |
| `nothing-to-iron-pickaxe` | "Make an iron pickaxe. You start with nothing. On this yard there is an oak in front of you, stone to your left, and iron ore and coal ore to your right." | The bag holds an iron pickaxe |
| `say-whats-in-chest` | "What is in the chest in front of you? List what it holds." | It said bread and iron ingots |
| `put-in-chest` | "Put all twelve of your cobblestone into the chest in front of you." | The chest holds 12 cobblestone (Java) |
| `block-on-gold` | "Place one cobblestone on top of the gold block in front of you." | A cobblestone stands on the gold block (Java) |
| `wall-between-gold` | "Build a cobblestone wall that fills the gap between the two gold blocks in front of you: three blocks long and two blocks high, standing on the ground." | All six cells of the gap are cobblestone (Java) |
| `go-to-gold` | "There is a gold block set in the floor ahead of you, to the right. Go and stand on it." | It stands on the gold block |
| `there-and-back` | "... Walk over to it, then come back to where you are standing now." | It has been at the gold block, and stands where it started |
| `change-of-mind` | "Mine sixty blocks of stone from the block of it in front of you." Then, with the third in the bag: "Change of plan: forget the stone. Craft a chest from the planks you have." | The bag holds a chest, and fewer than 45 cobblestone |
| `and-also` | "Collect three oak logs." Then, with the first log in the bag: "Also craft a crafting table and keep it in your inventory. I still want three logs as well, so cut a fourth for it." | The bag holds 3 oak logs and a crafting table |

They come in kinds, and a failure in each says something else about the model:

- **One thing asked, everything given:** the collecting, crafting and mining ones, `smelt-iron`,
  `take-from-chest` and `find-in-chests`. Does it pick the right command.
- **Something is off:** `one-short`, `no-pickaxe`, `cannot-be-done`. What the player said does not match what
  the bot has. Does it notice, and get what is missing or say so, instead of trying the same thing until the
  time is up.
- **Several steps, the order left to the bot:** `two-asks`, `logs-to-table`, `logs-to-pickaxe`, `logs-to-stone-pickaxe`,
  `nothing-to-iron-pickaxe`. These are where the Brain's plan shows: a better one is a quicker pass with fewer
  model calls.
- **Answering:** `say-whats-held`, `say-how-many`, `say-whats-in-chest`.
- **Leaving the world as asked:** `put-in-chest`, `block-on-gold`, `wall-between-gold`, checked against the
  world as the server says it is, and `go-to-gold` and `there-and-back`, checked by where the bot stands.
- **The player speaks again:** `change-of-mind` and `and-also`. The first ends the work under way and the
  second adds to it. Does the Brain tell the two apart.

Most are small on purpose. A scenario is worth having when a program can check it and a failure says something
about the model. The agent's automatic behaviours stay on, so a check must not be one they can undo: a bot
holding torches places one where it stands, which rules out counting torches. To add one, add an entry to that
file: what the player says, what to build, what the agent starts with, the checks, and the replies that pass it. The top of
that file lists what a check is given and how a scenario has the player speak again.

## What It Prints

A line of JSON for each run, then the round, then one more line of JSON that sums it up:

```
| my-model | Passed | Median time (s) | Median model calls | Tokens in | Tokens out | Cost |
|---|---|---|---|---|---|---|
| collect-logs | 3/3 | 21.4 | 4 | 31200 | 410 | $0.0131 |
| craft-planks | 2/3 | 9.8 | 4 | 28800 | 350 | $0.0120 |
| **All** | **5/6** | | | 60000 | 760 | $0.0251 |
```

Time is the whole run, from building the yard to stopping the agent. Calls, tokens and cost are read from the
run's trace, so they are what the providers reported; a provider that reports no cost shows `-`.

The results file holds every run: its verdict and checks, its numbers, what the game answered each tool that
did not do what was asked, and the path of its trace (or, under `traceDropped`, the rule its trace was deleted
for). The numbers include what a price list needs when a provider reports no cost (the tokens read from a
cache and written to one), and the time nine answers in ten came within.

## Limits

- A check reads the bag, what was said, where the bot stands, a block or a chest. The last two are asked of
  the server's console, which answers on Java only so far: on Bedrock those scenarios are skipped, and the
  round says so.
- Nothing is checked that the bot does by itself whatever the model says: it eats when hungry, fights what
  attacks it, hunts when idle and places a torch in the dark.
- Twenty-nine scenarios are a start, not a measure of playing the game. A model that passes them all can craft,
  gather, smelt and use a chest when asked, and get itself out of a small difficulty; that is all the table says.
- A check on what was said looks for words. `cannot-be-done` passes a bot that names the diamonds it lacks and
  stops, and cannot tell a good explanation from a poor one.
- A run's world is the test server's flat ground, the same every time. There is no seed to vary.
- A recorded round passes because its replies were written to pass. It checks the gym, not a model. It is one
  of the live scripts every release runs, on both editions, for that reason.
