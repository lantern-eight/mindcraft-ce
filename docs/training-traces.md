# Training Traces

A bot's models are asked thousands of questions in a run, and each answer is followed by what it led to
in the game: a tool that worked or failed, a task finished or given up, a death. That is exactly what a model
needs to be taught, or scored on, and without a record it is gone when the run ends. A training trace is
that record: every request as the model was given it, every reply as it came back, and what happened around
them, in files made to be read by a program later.

Mindcraft-CE's `log_all_prompts` writes each request as a text file for a person to read. A trace keeps
structure instead: messages and tool calls as data, the tool list that was offered, which call a tool result
answers, how a task came out. Nothing here trains a model. This is the recording that training, and scoring
one model against another, start from.

## Turning It On or Off

Recording is **on by default**. In `settings.js`:

```javascript
"training": {
    "capture": true,        // false records nothing
    "includeImages": true,  // false leaves pictures out and keeps a marker where each was
    "maxRunMb": 500,    // a run stops recording when its folder reaches this size
    "rules": [],            // which model endpoints' replies may be trained on (see "May It Be Used")
},
```

It works in every mode (Brain or not, native tools or text commands), with fair play on or off, and on both
editions. Traces are written under `training/`, which git ignores, and are never sent anywhere. Each checkout
writes into its own `training/` folder. The recorder is the module `training`, last on the agent's list of
modules ([framework.md](framework.md)); with `capture: false`, or with no `training` block at all, it is not
set up.

**Recording cannot break the game.** A write that fails (a full disk, a folder that cannot be made) warns once
and recording stops for that run; the bot plays on.

## What Is and Is Not Private

A trace is raw. It holds the chat as it was said, players' names, positions in the world, and your settings
and profile. Only one thing is taken out: **API keys.** Every value in `keys.json`, and every environment
variable whose name ends in `KEY`, `TOKEN`, `SECRET` or `PASSWORD`, is written as `[secret]` wherever it turns
up, and the settings and profile snapshots lose every field with such a name.

Keep traces to yourself as they are. Anything meant to be shared has to be scrubbed of names and chat first,
by whatever exports it; the manifest lists the player names seen for that purpose.

## May It Be Used

A model's replies can teach another model only when the terms of whoever served the request and the license
of the model that answered both allow it. A trace cannot know that, so it records what it was told by rules:

- **No rule, no permission.** An endpoint that no rule names is `unknown`, and a run with any endpoint that
  is not `allowed` is marked `not_allowed` as a whole.
- **A few rules are built in,** for providers whose terms are widely known to restrict it: OpenAI's, Anthropic's
  and Google's own APIs, and their models reached through a router (`openai/…`, `anthropic/…`, `google/…`).
  They say `not_allowed`. The models OpenAI and Google publish the weights of (gpt-oss, Gemma) are not among them
  when someone else serves them: like any open model they are `unknown` until a rule of yours names them. Terms
  change; read them yourself.
- **Your own rules go in `training.rules`** and are asked first. Each names endpoints by any of `provider` (the
  api name a profile uses), `host` and `model` (`*` stands for any run of characters), and every field given
  must match. `except` leaves out models that `model` would take in:

```javascript
"rules": [
    // A model whose license you have read, run on your own computer.
    { "rule": "my-local-model", "provider": "ollama", "host": "local", "model": "some-open-model*", "trainingUse": "allowed" },
],
```

The manifest records, for each endpoint, the answer and the name of the rule that gave it, so a run can
be checked long after the settings changed.

A provider can answer with another model than the one a request named, as a router does when it falls back.
The model that answered is then an endpoint of the run too (marked `served`), and is judged by the same
rules under the name the provider gave it. A rule that names a model exactly does not cover it under another
name, so the run is `not_allowed`: write model names with `*` where a provider adds a date or a tag.

## Where a Run Goes

A run is one start of an agent's process, until it ends. Each has a folder of its own:

```
training/<bot>/<runId>/
    manifest.json     what this run is
    calls.jsonl       one line per model call
    events.jsonl      one line per thing that happened
    decisions.jsonl   one line per typed decision (only with `decisions.enabled`)
    blobs/            large or repeated things, stored once
    scenario.json     the scenario played and its verdict (written by a test harness; absent in free play)
    labels.jsonl      ratings (added by anything, at any time)
```

`runId` is the UTC start time and four random hex digits, `YYYYMMDD-HHMMSS-xxxx`.

Traces are kept outside the bot's own folder, `bots/<bot>/`, on purpose. That folder is the bot's state: it
is copied, put back and cleared as a whole. A record of what was played belongs to none of that, and would be
copied with every save and lost with every folder that is replaced.

Rules every file keeps:

1. **A written line is never changed.** A later fact is a new line that names the earlier one by its ID.
2. **Each line of a `.jsonl` file is one whole JSON object.** A process that dies can leave the last line cut
   off; a reader skips it.
3. **A reader ignores fields it does not know.** Adding a field does not change `schema`, which is `2`.
   Schema 2 added `fork.line`. Until 3.0.0 there was a second line of releases, `framework`, which recorded in
   its own way and had version numbers of its own. A schema 1 run has no `line`, and is from `main` before 3.0.0.
4. **A blob is named by the SHA-256 of its bytes** and an extension (`blobs/<sha256>.txt`). A record refers to
   a blob by that file name.

`src/agent/training/read.js` reads a run back (`readRun`, `listRuns`).

## `manifest.json`

Small, and rewritten whole as the run goes.

| Field | Meaning |
|---|---|
| `schema`, `runId`, `botName` | |
| `startedAt`, `endedAt` | UTC. A manifest with no `endedAt` is a run whose process was killed |
| `fork` | `{version, line, commit, dirty}`: this code's version, the release line it is from (`main`; a run of the framework line, from before 3.0.0, says `framework`), its git commit, and whether files differed from it |
| `edition`, `minecraftVersion` | `java` or `bedrock`, and the game's version. Set when the bot spawns |
| `mode` | `{brain, rp, functionCalling}`, each true or false |
| `settings`, `profile` | Blobs: the settings and the profile the run started with, without credentials. One changed while it ran is in a `settings_changed` event |
| `endpoints` | Each model endpoint that made a call: `{role, provider, model, host, trainingUse, rule}`, with `served: true` when `model` is the one a provider answered with in place of the one asked for. `host` is a known provider's hostname, `local`, or `custom` for any other address |
| `trainingUse` | `allowed` only while every endpoint listed is `allowed`; otherwise `not_allowed` |
| `scenario` | `{id, playId, seed}`, when a harness started the run with `training.scenario` set |
| `players` | Player names seen |
| `calls`, `decisions`, `events`, `bytes` | Running counts. Exact once the run has ended |
| `truncated` | True once the size cap stopped the recording |

## `calls.jsonl`

One line per model call, written when the call ends. A call holds everything needed to ask the same question
again, of the same model or another.

| Field | Meaning |
|---|---|
| `callId` | `c1`, `c2`, … in the order calls were sent |
| `ts`, `latencyMs` | When it was opened (milliseconds since 1970, UTC) and how long the model took |
| `role` | Who asked: `brain`, `task`, `rp`, `conversation` (the single model, without Brain mode), `coding`, `vision` (any request about a picture, whoever asked), `summary` (memory), `diary` (the bot's day written up, [companions.md](companions.md#its-diary)), `classifier` (whether to answer another bot), or `text` for a request made under no role |
| `kind` | `tools` for the native tool request path, `text` for a plain completion |
| `provider`, `model` | The api name and the model's name as sent. A name that is a file's path is recorded as the file's name alone |
| `servedModel` | The model the provider says answered, when it differs (a router) |
| `params` | The sampling settings as sent |
| `template` | `{key, hash}`: the profile prompt the system prompt was made from (`task_agent`, `brain_agent`, …) and a blob of it before it was filled in |
| `system` | Blob: the system prompt as sent |
| `tools` | Blob: the tool list offered at this call, in order. Absent when none was offered |
| `messages` | The conversation as sent, whole, without the fresh block. OpenAI's shape is kept (`tool_calls`, with each call's `arguments` as a JSON string, and `tool_call_id`). A turn can carry more than that shape's fields, as the agent keeps them: a provider's own form of the turn, the model's thinking, and files a tool result came with, named by where they are on the computer that recorded. A picture is `{type: "image", blob}`, or `{type: "image", omitted: true}` with `includeImages` off |
| `fresh` | `{text, parts}`: the block of changing state, sent as one last user turn after the conversation, and what each part of it read, by placeholder (`$STATS`, `$INVENTORY`, …). `parts` is given for `tools` calls |
| `responseFormat` | The JSON schema asked for, when one was |
| `image` | Blob: the picture of a vision request |
| `reply` | `{content, toolCalls, reasoning, finishReason}`. `content` is raw: any `<think>` text is still in it, where the turn the agent keeps of the same reply (in a later call's `messages`) has only what follows `</think>`. `toolCalls` is a list of `{id, name, arguments}`. `reasoning` and `finishReason` are given when the provider reports them |
| `usage` | `{promptTokens, completionTokens, cachedTokens, cacheWriteTokens, costUsd}`, when the provider reports it |
| `status` | `ok`, `error`, `timeout` or `cancelled`. `error` then holds the message, and there is no `reply` |
| `retryOf` | The `callId` of the role's previous call, when this one asked the very same thing |
| `ctx` | For `task`: `{directiveId, step}`. For `brain`: `{wake}`, what woke it: `player_message`, `task_outcome`, `check_in`, `restart`, `death` (it is back after dying), `goal_waiting` (its goal has no job), `dusk` (night is falling and the bot is in the open), `wish` (nothing was asked of it, and it was given ideas for its free time), `limit_lifted` (a usage limit no longer holds it), `follow_up` (it is acting on its own tools' results), `event` or `system` |
| `state` | The bot when the call was opened: `{pos, dim, health, food, inventory, timeOfDay}` |
| `seq` | `{before, after}`: the events numbered above `before`, up to `after`, happened while the call was out |

**`messages` is stored whole on every call,** though most of it repeats from one step to the next. Each line
then stands alone. Runs compress well when disk matters.

**The request is recorded as the model was given it:** after the request path's own last changes (old
pictures dropped, building inspections shortened), and before it is reshaped for one provider's API. The same
record therefore reads the same whichever provider answered.

Some things to know when reading calls:

- The code writers send their requests under the Task's role. They are recorded as `coding`, so `task` is only
  the Task's own requests.
- A plain completion whose provider failed inside its own code may come back as an apology in the reply text
  rather than as an error. Such a call says `ok`.
- **A reply that could not be used is a call with `status: "error"` and no `reply`:** an empty one, one cut off at the
  output limit, or one whose tool call could not be read. `error` says which, and `usage` what it cost. The model is
  then asked again, at most twice, and that is a call of its own: its `messages` are the failed call's with one more
  user turn, `[Reply not used] …`, which says what was wrong. The calls after it carry neither.
- **Which model answered is on the call,** `provider` and `model`, whatever the settings name for its role. A model that
  failed and the one asked in its place (`fallback_model`) are two calls, the second with the first as its `retryOf`,
  and both are endpoints of the run. A `check_in` of the Brain can be another model's than its other calls.
- Embedding requests and speech are not recorded.

## `events.jsonl`

One line per thing that happened: `{seq, ts, type, …}`. `seq` counts from 1.

| `type` | Fields | When |
|---|---|---|
| `run_start`, `run_end` | `reason` on the end | `reason` is the shutdown message (a stop from the MindServer, a kick, a lost connection, `Stopped (SIGINT).`), `settings changed` when the `training` setting was changed as the bot played, which starts a run of its own, or `exit:<code>` when the process ended another way |
| `settings_changed` | `changed`, `settings`, `profile` | Settings were changed on the MindServer's page and the bot took them up as it played. `changed` names them; the other two are blobs, as in the manifest, of all of them as they are from here on |
| `chat_in` | `from`, `text`, `kind`, `taken` | A message that came in for the agent, once, where it came in: a player's chat as soon as it is translated (before the listen cooldown), anything else as it is handled. `kind` is `player`, `bot` or `system`. `taken: true` marks one a module answered itself, which never reached history or the model; its line comes after what that module did. Chat the bot only [overheard](companions.md#whom-it-listens-to) has no line: it did not come in for the agent. It is in a call's request, where the model is told how things stand |
| `chat_out` | `text`, `to` | What the bot said. `to` is who it answered, or null for words said in open chat to no one (a mode's, a reflex's). `via: "bot_conversation"` marks a reply sent to another bot's conversation, which the game's chat never shows. With `chat_bot_messages` on, that reply is also shown in open chat as `(To <bot>) …`, a second `chat_out` with no `to` |
| `tool_end` | `callId`, `toolCallId`, `name`, `ran`, `status`, `code`, `text`, `durationMs`, `attachments` | A tool call ended and its result went into the conversation: the Task's tools, and the Brain's own (`directTask`, `say`, goals). `callId` is the model call that asked. `ran` is the tool that ran, when the model called another to run it (`useTool`, [short-tool-list.md](short-tool-list.md)). `status` is one of `ok`, `partial`, `failed`, `blocked`, `cancelled` |
| `reply_dropped` | `callId`, `reason` | The reply came back and the game did not use it. `interrupted`: the work was cancelled or replaced while the model was answering. `superseded`: a newer message came in first |
| `directive_start` | `directiveId`, `objective`, `briefing`, `constraints`, `tools`, `model`, `source`, `byCall` | The Brain gave the Task work, or began a [short order](companions.md#short-orders). `byCall` is the Brain call that did. A short order's `objective` is its steps, such as `goToPlayer(Sam, 3)`, and no `task` call belongs to it |
| `directive_end` | `directiveId`, `outcome`, `steps`, `summary`, `state` | `outcome` is `done`, `blocked`, `paused`, `stopped` or `error`. `done` is what the Task said of its own work: nothing checked it |
| `goal` | `op`, `name`, `target`, `verified` | `op` is `add`, `complete` or `remove`. For a goal with an inventory target, `verified` is whether the bag held it when completion was claimed |
| `death` | `message`, `pos` | |
| `mode` | `name`, `what`, `ended` | A reflex acted without the model (fled, ate, defended). Written as its action ends; `what` is what the modes and the reflexes said since the last `mode` line, and `ended` is how the action came out in its own words, up to 300 characters, where it says: "Took cover from the pillager (covered)." |
| `memory_saved` | `hash` | The memory summary was rewritten; `hash` is a blob of the new one |
| `interrupt` | `by`, `what` | Work was stopped from outside the Brain: by a player's message (their name), by a tool the model called that ends its work (`model`: `stfu`, `restart`; its `stop` only halts the bot, so it interrupts nothing), or by the game (`system`) |
| `sample` | `pos`, `dim`, `biome`, `health`, `food`, `bag`, `activity`, `action`, `asking`, `job`, `usd`, `time`, … | How the bot stands, every ten seconds. `time` is what the time since the last one went on, in milliseconds for each activity ([run reports](run-reports.md)) |
| `black_box` | `diedAt`, `pos`, `dim`, `lost`, `seconds` | The half minute before a death, second by second, and what the bot lost. Written a second after the respawn. `lost` is null when the run ended before the bot was back, with its bag as it was |
| `alarm` | `kind`, `state`, `text`, `since` | `kind` is `trapped`, `death_loop`, `locked_out` or `stalled`; `state` is `raised` or `cleared`; `since` is when the trouble began |

The last three are the run log's (`run_log`, on by default).

A tool call in a reply with no `tool_end` never ran, or was running when the work was cancelled.

## `decisions.jsonl`

With typed decisions on (`decisions.enabled`), one line per question asked:
`{callId, ts, latencyMs, purpose, provider, model, state, questions, answers, costUsd}`. `callId` is `d1`,
`d2`, …; `purpose` is `chat_triage`, `task_status` or `goal_check`. A decision that got no answer has
`status: "error"` and the `error`.

## `scenario.json` and `labels.jsonl`

These two are not written by the agent. `src/agent/training/annotate.js` writes both.

**`scenario.json`** is written once by whatever ran a scenario:
`{schema, scenarioId, suite, playId, seed, startedAt, endedAt, verdict, reason, checks, timeMs}`. `verdict` is
`pass`, `fail` or `error`. `error` means the harness broke, not the model: leave such a run out of scores and
out of training. `checks` is a list of `{name, passed, detail}`. `playId` names one playing of the scenario,
and bots that played it together share it. A run whose manifest names a scenario and that has no
`scenario.json` was never judged (the harness was stopped): treat it as an `error`.

**`labels.jsonl`** takes ratings, during play or long after: `{ts, target, rating, note, by}`. `target` is one
of `{callId}`, `{toolCallId}`, `{directiveId}` or `{run: true}` (the thumbs beside a tool call in the MindServer page's
Activity section write a `{toolCallId}`, and the last one counts); `rating` is `up`, `down` or 1 to 5; `by`
is `human`, `judge:<model>` or `rule:<name>`.

## What a Trace Answers

| Question | Read |
|---|---|
| What was the model asked, exactly? | A call's `system`, `tools`, `messages` and `fresh` |
| May this run be trained on? | The manifest's `trainingUse` |
| Did the game use this reply? | `status` is `ok`, and no `reply_dropped` names the call |
| Did the command work? | The `tool_end` with the tool call's ID |
| Did the task work out? | `directive_end.outcome`, `goal.verified`, `scenario.json`, `labels.jsonl` |
| What would another model have said here? | Send the call's `system`, `tools`, `messages` and `fresh` to it |
| What did the model cost, and how fast was it? | `usage` and `latencyMs` |

## How It Attaches

The recorder is a module (`src/agent/training/`), and it attaches only where the kernel lets a module attach
([framework.md](framework.md)); nothing of the agent is replaced or wrapped.

- **Model calls** at the model points (`src/models/points.js`): `MODEL_CALL` stands round each request, from
  the moment it is put together to its reply, with the conversation as the provider is given it; `MODEL_USAGE`
  tells what the usage meter counted of each answer, inside the request it belongs to; `DECISION` stands round
  each typed decision.
- **Chat** at the turn's points (`src/agent/turn/points.js`): `MESSAGE` for each message where it comes in,
  `TURN` for the agent's answer to it (which says who an `interrupt` came from), `REPLY` for what the bot says.
- **Modes** at `ACTION` (`src/agent/action/points.js`), for each action labelled `mode:<name>`.
- **The rest as facts** (`src/utils/facts.js`), told where they happen by the code they happen in: the agent
  system's directives, stops, Brain tool results, Task tool results, goals and replies not used; the prompter's
  replies overtaken by a newer message; the history's memory summary; what the modes say.
- **The game** from the bot's own events (the first spawn, players joining, deaths), and **the end** from the
  kernel's `end` lifetime, which is told why the agent is ending.

## Limits

- A run is usable for training as a whole or not at all. One request to an endpoint that is not `allowed`
  marks the run.
- Names, chat and positions are recorded as they were. Do not share a trace as it is.
- What woke the Brain (`ctx.wake`) is read from text the game writes for the model, and follows its wording.
- `interrupt.by` names the player whose message was being handled when the work was stopped, if no model had
  been asked about that message yet. Once one has, a stop in that message's wake is taken for the model's own
  (`model`). A stop that came from the game (a death, a shutdown) says `system`.
- Without native tools, a reply thrown away because the bot was told to be quiet while the model answered
  carries no `reply_dropped`.
