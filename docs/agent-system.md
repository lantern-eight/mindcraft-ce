# Agent system

Native function calling defaults to **on**. Brain/Task/RP, decision endpoints and
per-task model selection remain optional. Existing text commands, profiles,
vision, embeddings, Docker and MindServer remain available. ACP is deferred;
the experimental retrieval-augmented memory code has been removed.

## Native tools and prompts

Global settings are in `settings.js`; individual profile values override them.
Set `use_function_calling: false` explicitly for the legacy text-command agent.
Player-entered `!commands(...)` work in either mode.

Native requests support OpenAI-compatible chat-completion clients, Claude,
Gemini, Ollama/Cloud, Andy and Hugging Face chat completion. The model must
support tools. A provider that can't fails explicitly. Model prose is never executed as a native call.
Signed Claude/Gemini content and tool-call IDs survive subsequent turns.

**A reply that can't be used does not end the job.** When one is empty, cut off at the output limit, or has a tool
call that can't be read (no name, arguments that are not JSON), the model is told so in one line and asked again, at
most twice in a row; after that the request fails. The line is sent after the conversation for that request alone, and
neither it nor the unusable reply is kept in the conversation. A refusal, a wrong key, a model that doesn't exist, a
usage limit and a cancelled request are not asked again. A lone tab from the single agent is no empty reply: it is how its
prompt has it say nothing. A bad argument in a call that can be read is no failed reply: the tool answers with what is
wrong. Arguments written into the text of another, as tags (`Get wood.</objective>\n<parameter name="briefing">…`), are
taken apart first (`src/models/argument_tags.js`), and the model sees its call as it was meant.

**A conversation that is too long for the model** is asked about with its older half left out, again if need be, for that
request alone. The conversation itself keeps all of it.

Tools use the existing command registry and implementations. Types, required
arguments, numeric ranges, block/item names, blocked actions and coding flags
are checked before execution. Outcomes distinguish success, partial progress,
failure, blockers and cancellation; readable results remain in bot history.
Text, summary, code, vision and embedding interfaces retain their contracts.

**Several calls in one reply** are carried out in order, and the next goes on when one fails: they are mostly tries of their own,
such as one block after another. The exception is a walk to a place (`goToPlayer`, `goToCoordinates` and the like) that did
not get there. What the same reply was to do there is answered "NOT executed", since it would be done somewhere else. Questions,
other walks, actions at coordinates of their own and those that are the same anywhere (`equip`, `setMode`, `fetchItem`) still
go on, and so does the rest once a later walk gets there.

**Spoken to while it works,** an agent without a Brain hears it in the work under way, at its next step (`src/agent/agents/hearing.js`):

- The model reads what was said as a turn of its own, with its tools at hand. It answers in words and goes on with its next call
  in the same reply, or makes the calls for what it is asked now. A reply of words alone does not end the work: the model
  is asked once whether to go on.
- When a person speaks, the actions still to come in the reply under way are answered "NOT executed", so that it reads them
  first. The action being carried out is finished, and only a plain `stop` cuts it short.
- `!collectBlocks`, and `!attack` with a number, end early for a person: between two blocks or two kills, with one done at the least,
  and never while the bot is in water or in the air. The result says how many are done and how many are left, and
  is neither a failure nor a stall. Code the model wrote itself gets all the blocks it asked for.
- An endless follow, or a stay for good, goes on while the model answers.
- The words go to whoever spoke, once. What comes in too late for the work to read is answered right after it, once for all the
  people who spoke. A stop ends the work and drops what was said during it.
- Another bot's words are read at the next step too, and no action waits for them. Which of them come this far is
  settled before ([Bots talking to each other](#bots-talking-to-each-other)).

A Brain hears players beside the work in any case, and an agent on text commands answers each message as it comes.

Native mode uses `profiles/defaults/tools/*.xml`. With legacy commands,
`prompt_format: "xml"` selects `profiles/defaults/commands/*.xml`; `"auto"`
retains JSON prompts. The old `use_xml_prompts` flag still works. Explicit
profile prompts win over templates. Fresh world state ends each native request
rather than being baked into static rules.

## Narration

```json
{
  "tool_narration": "periodic",
  "tool_narration_every": 3,
  "tool_narration_max_silence_seconds": 30
}
```

`all` narrates each tool, using accompanying assistant content when available and
a factual fallback otherwise. `periodic` updates after N completed calls **or**
T seconds of silence during an active call. Long actions can report actual
mining progress without waiting for another model response. Both cadence
settings apply **only** to `periodic`. `none` suppresses routine tool chatter.
Answers, questions, important blockers and completion remain visible. Recoverable
failures do not announce every retry; repeated failures are explained once in
plain language, to a person who asked a bot without a Brain. With one, the Brain reads
what failed and says what the player should hear. Another bot is never told, nor is the
chat when nobody asked. Internal action output stays in logs/history. Periodic narration
prefers useful accompanying model text and otherwise describes the action in
ordinary language, without tool names, mode names, coordinates or pathfinding logs.
Cancellation removes timers and pending narration. RP/decision filters cannot
suppress required progress messages.

The single-agent native loop remains busy while waiting for responses and between
tool calls, so idle automatic behavior does not compete with the model's next
action. Once work finishes, automatic behavior resumes. Placing a matching block
that is already present succeeds without using another item or retrying it.

## Brain, Task and RP

```json
{
  "use_brain_agent": true,
  "use_rp_agent": false,
  "brain_check_in_seconds": 60
}
```

Brain requires native tools. It manages goals and calls `directTask`,
`injectNote`, `stopTask`, `say` and `wait`, and `quickAction` for a
[short order](companions.md#short-orders) it carries out itself. Goal bookkeeping continues to a
handoff or reply. A reply ends the turn, unless the Brain looked something up or noted something beside it with no job
and no goal of its own: it is then asked, once, whether there is a job to give, since nothing would wake it. Task executes tools and returns with `taskDone`/`taskBlocked`.
Directives carry IDs, objectives, briefings, constraints, source players, tool
grants and model IDs. `requestTools` only expands grants within normal permissions.

**When nothing is left to do, the Brain is told so.** With no goal open, the end of a job, the last goal's end and the word in
the morning say that nothing will wake it until someone speaks, or what else there is that will: a night that ends (`nights`), time to
itself (`wishes`), a part of a shared project offered to it (`shared_projects` in company). So does `wait`. A helper, which starts
nothing by itself, is not told. They also bring up what a
person last asked for, in their own words, with how long ago that was, and one time: the goals made of it may have been only the
first part. What that person called off is not brought up, nor is what was done with no goal made of it, but for the word at the
end of that job. This costs no request of its own.

**The limits of a job are the bot's own, unless a player's name is on them.** The Brain gives a job limits ("within 60 blocks"), and the
Task, which reads them as they stand, used to take them for somebody's orders: it gave the job back and asked for a permission
nobody was there to give, and the memory kept them as rules. The Task is now told that the bot set them itself, or whom the job is for
and what that player said, in their own words. A job is for whoever the Brain answers with it. What follows from that job is
theirs too until it is done, and after that as long as a goal the Brain set for them is open. Anything else is the bot's own idea. A job that is given back for one reminds the Brain that it can change it. The
conversation has each job and who it was for, without its limits, and the prompts for the memory (`saving_memory`) say that
the limits of a job end with it, and that a player's rule lasts, under the player's name.

A note (`injectNote`) is for the job it was given to. When that ends before reading it, the Brain gets the note back with the
job's result, and the next job never sees it.

A job given while another is under way is taken for what it looks like. The same one in other words, or with more to it
(half its words or more are the same), goes to the work under way as context, whole: objective, briefing and constraints. A
different one takes its place, and the Brain is told which job it replaced. The Brain can say which it means:
`replace: true` always starts anew, `replace: false` never does. During a [short order](companions.md#short-orders) the
new job waits for its end, and of two given meanwhile the later one comes: the Brain is told which that replaces. Replacement
cancels the old action/request before starting another. Plain `stop` (optionally
addressed to the bot by name) cancels without inference. Stale model replies and
cancelled action continuations cannot start work. Repeated unchanged tasks are
bounded. Completion wakes Brain once; timed checks run while a directive is
active, and while a goal is. `brain_check_in_seconds: 0` disables timed checks.

### What wakes the Brain unasked

- **The end of a job,** and a check on one that is running, every `brain_check_in_seconds`.
- **A death.** Once the bot is back and has stayed alive five seconds, the Brain is told what happened, which job
  it cut short and its goals. Deaths close together are told at once, no later than 15 seconds after the first
  respawn. A single agent is asked to go on when a death cut its answer short.
- **A goal with no job.** After half a minute with nothing under way the Brain is asked for the next job toward it,
  then after 1, 2 and every 4 minutes, until a job starts or someone speaks. With no goal, an idle bot asks no model anything, but for
  a companion's [wishes](companions.md#what-it-does-with-free-time) and its [diary](companions.md#its-diary), once a day of
  the game at most, and the word in the morning.
  What a player has the bot do by command (`!followPlayer`, `!stay`) counts as something under way until it ends, however
  long that is.
- **A goal of its own that nothing comes of** for three days of the game: once, whether it still wants it
  ([brain.md](brain.md#goals)).
- **An event it could not be told.** When the request that told it failed, it is told again after 30 seconds, then after
  60, 120 and 240 more, until one goes through, a player says stop, or those are over.
- **A usage limit that lifts.** When one cut a job short, or a message found no answer, the Brain is told once there is
  room below the limit again, with the job, whether there is a goal or not. A single agent is asked to go on.
- **A word from its lead,** for a [helper](companions.md#a-helper-and-its-lead). What the helper says back wakes nobody.
- **A short order that failed,** that cut a job short, or whose follow ended by itself. One that went well is not told, unless
  it was the Brain's own idea and nothing is left to do after it.
- **The last goal, when the bag fulfils it** outside a job, as when a player hands the bot what it was after. When the Brain is at something just then, it is told once that is over.
- **The morning,** once a night, when nothing is under way and nothing was asked of the Brain since nightfall. A bot that never had a job or a
  goal is left alone, so one that was only told "hi" costs nothing. A [helper](companions.md#who-the-bot-is) is told only when it was in a
  shelter or in bed on an order.
- **Nightfall,** once a night, when the bot is out in the open with a job or a goal
  ([nights-and-deaths.md](nights-and-deaths.md#at-nightfall)).

Work a player stopped stays stopped: until someone asks for something again, neither a death, a goal nor a wish wakes
the Brain, over a restart too (`load_memory`). Players who talk to each other are not asking the bot
for anything: with [`addressing`](companions.md#whom-it-listens-to) on (the default) it doesn't take their lines as said to it, and
decisions, when on, weigh what does reach it. Only a stop or `!stfu` holds the goals: `!restart` and `!clearChat` end the work in hand, and the
goals are taken up again. Nothing is asked while a usage limit is reached; once it lifts, an open goal is taken up
again.

### When a job gets nowhere

A job ends as blocked by itself, without waiting for the model to give up:

| What happens | Warned at | Ended at |
|---|---|---|
| The same call fails in the same words | the 2nd time | the 3rd |
| The same call gives the same result, and nothing changes | the 3rd | the 5th |
| The same few calls go round, and nothing changes | the 3rd round | the 4th |
| Calls of any kind, and nothing changes | the 12th | the 20th |

A change is something new in the bag, a block broken, or ground the bot had not just stood on. For a call that fails,
a step or two is no change: only ground gained by a walk or a dig, something new in the bag, or another action done
in between starts its count again. So a walk that gets a little further each time goes on, and a craft that can't be
made is tried three times wherever the bot stands. The Brain is told the last failure in the tool's own words
(`blocker`), and that nobody has told the player yet: what they hear of it is the Brain's to say.
The same goes for a job that gives up with a reason too technical for the chat, one with coordinates or a tool's name in
it. A single agent asks the player for another way to go about it.

### What a stop ends

Who asks decides how much a stop ends. A model halts the bot; it doesn't throw away what a player asked for.

| The stop | What the bot is doing | The work it was asked for |
|---|---|---|
| A player's: `!stop`, or on native tools a plain "stop" | Halted | Ended, with everything waiting behind it. No model is asked |
| `stop` run from the MindServer page | Halted | Ended, the same way |
| `stop` called by the Task | Halted | Goes on: the Task is told the bot has stopped, and takes its next step |
| `stop` called by the single agent (no Brain) | Halted | Goes on, the same way. The next player's message still gets its answer |
| `!stop` written by a model on text commands | Halted | Goes on, the same way. Answers it began earlier and has not finished end |
| `stopTask` called by the Brain | Halted | That task ends. The Brain is asked what comes next, unless it said so in the same reply |

A player's plain "stop" also ends what the bot would start again by itself: an endless follow it would pick up when
idle, and a `!goal`. `!stop` leaves a `!goal` on, and says so; `!endGoal` ends it. Stopped or replaced by the Brain, a
job takes its follow with it.

A message a player sent within `listen_cooldown` of a model's stop is still answered: the model had not read it
when it stopped the bot. A player's own stop acts at once, without that wait, and drops the answer to what was said
before it.

Inventory goals are checked against actual held items. A failed check prevents
the rest of its completion announcement batch. The Brain speaks in
the bot's own voice ([character](companions.md)); `use_rp_agent: true` has RP reword its
replies as well, one more request for each, and narration bypasses it. This is supervisory
Brain plus a separate optional decision service. The Discord Instinct/Deepthink
description is design context, not an additional implemented layer.

`agent_max_steps` (50), `agent_max_tool_calls` (80) and
`max_tool_calls_per_response` (12) bound loops/batches.
`request_timeout_seconds` (120) bounds native requests. Stopping aborts supported
provider requests and ignores late replies; consumed usage is not refunded.

Versioned goals, checklists, RP notes, locations and directive snapshots are
saved atomically in `bots/<name>/memory.json`. Enable `load_memory` to restore.
Existing history files remain readable; corrupt files are preserved separately
and startup continues. Locations and active objectives require the same
server/world/dimension scope. Restored objectives are reassessed against fresh
state. Set `world_id` when a server hides its seed or you need explicit world
identity. Generated augment registrations remain session-local.

The bot's memory, a summary of what left its conversation, is in the same file. A new summary far shorter than the
long memory it would replace has lost most of it, so it is not used, and the model is asked again with the next
message. The last ten memories that were replaced are in `bots/<name>/earlier_memories.json`, the newest last. To give
a bot one of them back, stop it and put the text in `memory.json` as `memory`.

## Bots talking to each other

Bots of one MindServer talk in conversations of two. `startConversation` opens one, what each says is then sent to
the other, and `endConversation` closes it. It works the same whichever way each bot calls its tools: native tools,
text commands, or a Brain on either side.

- **An ending reaches the other bot.** It goes as a message that carries `!endConversation("name")`, sent for a bot
  on native tools and written by a model on text commands. The conversation is over on both sides at once, even
  for a bot that is busy. The same goes for a bot told `!stfu`, and for one that turns to another bot.
- **An ending asks no model anything.** The other bot finds it in its history, a Brain in its own, with the last
  words said. A goodbye is not answered, so two bots can't go on saying goodbye, and work one asked of the other
  goes on. A goal paused for the conversation is taken up again.
- **A third bot that asks for a conversation is turned away,** each time it asks, by an ending with the words "I'm
  talking to someone else, try again later."
- **The Brain hears the answer, not the job.** A job that speaks to another bot is told so as it sends its words, and
  doesn't wait for a reply it would never see.
- **A bot that waits for an answer** and has nothing to do is told so after 30 seconds, then after 60, 120 and so
  on, for as long as the conversation lasts. If its last words asked for nothing, no answer is owed, and it ends the
  conversation after the 30 seconds.
- **Talk about nothing comes to an end.** Two bots shut in for the night would tell each other so until morning. When
  neither asks the other for anything, two such lines are answered. The next goes into history, no model is asked, and the
  conversation is over. A question or a request is always answered, and so is the first word of a conversation.
- **Nothing is told twice.** What a bot says to another by itself, or in open chat with other bots about, is left out when
  one of its lines of the last 15 minutes had it already (`src/agent/bot_talk.js`). What it says to a person never is.
- **A request that fails** is said in open chat, where people see it, and not to the other bot, which would answer it.
- **A partner that leaves the game** ends the conversation after ten seconds, and the bot is told once.
  A bot that restarts with its memory takes the conversation up again, and the other joins in, also when it had
  given the first up.
- **A player's stop ends work, not a conversation.** `!stfu` ends both.

A helper and the bot that leads it have a shorter way, with no conversation to open or to end: [a helper and its
lead](companions.md#a-helper-and-its-lead).

## Role models and task selection

`brain_model`, `task_model` and `rp_model` accept the same string/object model
configuration as `model`; each falls back to it. `rp_model` also writes a companion's
[diary](companions.md#its-diary), with `use_rp_agent` on or off and without Brain mode too. `code_model` and `vision_model`
still work. To let Brain choose a Task endpoint:

```json
{
  "brain_model": "ollama/planner",
  "task_model": "ollama/worker",
  "rp_model": "ollama/social",
  "model_selection": {
    "enabled": true,
    "default_task_model": "worker",
    "models": [
      {"id": "worker", "model": "ollama/worker", "notes": "Routine gathering", "scores": {"mining": 8}},
      {"id": "planner", "model": "ollama/planner", "notes": "Complex tasks"}
    ]
  }
}
```

These are placeholder names; configure installed/available models. Only enabled
roster IDs can be selected. Entries require unique IDs and configured models.
Notes/scores are user hints, not benchmark guarantees. One endpoint is retained
for each directive.

Three more uses of the roster, all on native tools and none of them on until set:

- **`fallback_model`: another model when one fails.** An entry's ID. When a request fails for good (after the retries of
  its client, and after the model was asked again for a reply that could not be used) or runs out of
  `request_timeout_seconds`, this one is asked the same thing once. The next request goes to the model of its role
  again. It stands in for every role, also with Brain mode off. A refusal, a usage limit and a cancelled request are
  not handed on. Give the entry its `pricing` when a USD limit is set and its provider reports no cost.
- **`check_in_model`: a cheaper look at a running job.** An entry's ID. It answers the Brain's routine checks
  (`brain_check_in_seconds`). Whatever follows from its answer, and everything else, is the Brain model's.
- **A stronger model after failures.** When a job with nearly the same objective failed twice on one model, the Brain is
  told so, with the entries whose `scores` are higher on average, and may name one for the next try.

A conversation then holds turns of more than one model. What only the model's own provider can read (signed content,
thinking) is sent to that provider alone, and the others get the text and the tool calls.

## Optional decisions and usage

`decisions.enabled` defaults to false and makes no calls when disabled.
Providers `typesafe`, `openrouter` and `openai` use typed predicate, choice and
score contracts. Applications are chat addressing/intent, done/blocked/continue
checks and evidence-based subjective goal checks, independent of Task routing.

```json
{
  "decisions": {
    "enabled": true,
    "provider": "openrouter",
    "timeout_ms": 4000,
    "min_confidence": 0.6,
    "min_probability": 0.85,
    "chat_triage": true,
    "task_status": true,
    "goal_check": true
  }
}
```

Keys come from `TYPESAFE_API_KEY`, `OPENROUTER_API_KEY` or `OPENAI_API_KEY` in
`keys.json`/environment. Optional `model`, `url`, `api_key: "env:MY_KEY"` and
`pricing` override defaults. Uncertainty, refusals, malformed answers, missing
keys, timeouts and outages fall back to ordinary Brain/Task behavior. Explicit
stops bypass decisions. Decisions cannot override inventory checks. Confirm
account/model endpoint access; adapter tests do not establish access. Wire
references: [TypeSafe OpenAPI](https://api.typesafe.ai/openapi.json) and
[OpenAI Decisions](https://developers.openai.com/api/reference/resources/decisions/methods/create).

`usage_budget` accepts optional `usd_per_session`, `usd_per_day` and
`tokens_per_hour`; `null` disables a limit. Instrumented Brain, Task, RP,
summaries, code/vision requests and decisions share the meter. Daily/hourly
windows persist in `bots/<name>/usage.json`; session totals reset. Calls, tokens,
cached input, latency and available costs are exposed through MindServer, and its
page can change the limits while the bot runs ([Usage](mindserver-page.md#usage)).
Provider errors may omit usage. Unknown prices stay unknown. Embedding requests count too, as the role `embedding`; one
that gives no price or counts holds no limit up. A typed decision counts once it was sent, also when it failed or its
answer can't be read. When the usage file can't be written, the bot plays on, and a restart forgets what it did not hold.

`model_pricing` supplies `input_per_million`, `output_per_million` and optional
`cached_input_per_million` in USD for default role models. Roster entries and
decisions accept their own `pricing`. Use accurate rates for configured models.
A request that was cancelled or failed, or a reply that left its figures out, is charged as much
as the dearest finished request of its model; one the provider turned away (a rate limit, a bad
request) or that never reached it (no network) ran no model and costs nothing. With a USD cap, a finished response from a model that has
never given a price blocks subsequent inference rather than pretending it was free. Limits are checked before requests; a completed or
concurrently in-flight request can cross a cap. They are not a billing guarantee.
Prefer token limits when reliable cost data is unavailable.

**The bot speaks of a limit once.** At 80% of one it warns, when one is reached it says so with how long it lasts, and
once it can go on it says that: a line each, in open chat. Someone who was not there to hear that it is paused is told
when they speak to it. A job the limit cut short is `paused`, not failed. After a limit was reached, work nobody is
asking for (a goal, that job) starts again only when less than 80% of it is used, since tokens leave the hour a request
at a time; what a player asks goes out as soon as the limit allows it.

**Shortly before a limit is reached the bot gets somewhere safe** (`src/agent/budget/last_of_it.js`). When about five minutes
of it are left, by how fast it went lately, and never less than 1% of it or more than 10%, no job goes on. The bot goes home if
that is within 48 blocks, sleeps if it is night and it has a bed, or shuts itself in, by day too, and stays there until the
limit lifts, a walk is asked for by command, or something gets in. The rest of the limit answers people. That takes no
model, but the [nights](nights-and-deaths.md) module (`nights`, on by default) and its mode. In peaceful and in creative
nothing is kept back. A limit you set anew while the bot waits like this is used to its end. A single agent (no Brain) can
be in the middle of a job then, and gets safe when that is over or the limit is reached.

The meter's snapshot, which the MindServer hands out, has `limits` (each with `limit`, `used` and `share`), `state` (`ok`, `paused` or `unmeasured`) and `resumes_at`.

Replies without token counts pause further requests the same way when a token cap is enabled.
Unknown daily costs remain flagged across restarts; restarting does not turn
unpriced usage into zero-cost usage. A model's first price settles its earlier
replies without one, so a USD limit can be set while the bot runs. A daily limit
set then starts without the unknown costs from before the last restart. When the
models or their prices change while the bot plays, `usd_per_session` starts without
the unknown costs from before, as after a restart, and `usd_per_day` keeps them.

MindServer's **Agent status** panel shows effective modes, objective, role models,
goals, usage and decision diagnostics. Settings exposes the corresponding
controls, and most changes are taken up as the bot plays
([how](running.md#changing-settings-while-a-bot-plays)).

## Mining and recovery

The prismarine-block patch corrects modern tool-speed material lookup, retaining
harvest restrictions and enchantment/environment effects. Mineflayer waits for
server updates instead of predicting air. Collection revalidates targets/tools,
retries coordinates boundedly, approaches buried ore and counts requested breaks
separately from drops. Failed coordinates expire after 30 seconds or a changed
block state.

Unstuck measures useful travel and expected dig time, allowing healthy stationary
obsidian mining. Recovery/cancellation settle actions without routine restarts.
Ownership prevents late work from controlling replacement actions. See
[dependency patches](../patches/README.md).

## Code and existing knowledge tools

`allow_insecure_coding` remains false. `newAction`, `executeCode`, `generateAugment`
and generated augments require it. Generated code has host access; names are
validated and registrations are bot-scoped. Each loop in generated code checks
for a stop at the top of its body, so the code ends when its action is stopped,
and at its action's time limit even when it never awaits. `searchSkills` retains the skill
library; `searchWiki` reads the Minecraft Wiki ([tool results](tool-results.md#the-minecraft-wiki)). No LanceDB memory tables or
`searchMemory` tool are required.

## Verification

```sh
npm test
node tests/live/mining_scenarios.js
node tests/live/agent_scenarios.js
node tests/live/narration_scenarios.js
node tests/live/conversation_scenarios.js
# Uses the model configured in andy.json and consumes its allowance:
node tests/live/agent_scenarios.js --live-model
```

Use Node 22.13+ (tested: 22.23.3). Default tests use local stubs and no paid
inference; discovery tests need loopback permission. Live tests need Java 25 and
a Minecraft Java 26.4 jar at `server_data/local-test/server.jar`, or set
`MC_TEST_SERVER_JAR`/`MC_TEST_JAVA`. Tests create separate worlds ignored by Git,
and each start clears away the worlds of runs over an hour old, keeping what the
scripts wrote there (results, replies, the agent's log); `MC_TEST_KEEP_WORLDS=1`
keeps them whole.
Keep the default test ports (Minecraft 55918 and MindServer 8083) free.

The replay provider accepts JSON/JSONL `{role,text,calls}` records for controller
regressions; optional per-record `delay_ms` reproduces inference gaps and supports
cancellation. The narration scenario uses the default single-agent loop, automatic
torch behavior, real placements and chat output. Run fixtures sequentially when
they share test ports. Gameplay checks use real server state/inventory. See
[verification notes](agent-system-verification.md) and [design provenance](agent-system-roadmap.md).
