# The Framework: How Modules Attach to an Agent

Every feature this fork adds is a **module**: a folder under `src/agent/` with a manifest. So are three parts
every agent came with, which stock code reaches only through points: the goal (`self_prompting`), the camera
(`vision`) and the reflexes on the physics tick (`tick_reflexes`). Mindcraft-CE has the same framework, with those three,
world memory and fair play as its modules; the points and modules beyond those are this fork's. An agent sets its modules
up through a **kernel**, which also tells them when the moments of the bot's life come and undoes what they attached. This
page is the contract between the two.

## At a Glance

| What | Where | What it is |
|---|---|---|
| The list of modules | `src/agent/modules.js` | The one file that names them all. Its order is the order everything runs in |
| A module | `src/agent/<module>/index.js` | Exports the module's manifest as its default |
| The kernel | `src/agent/framework/` | One per agent. No game code |
| Your own modules | `extra_modules/` | Named in the `extra_modules` setting. The folder is not committed |

## A Module

A module's `index.js` exports a manifest made with `defineModule`:

```js
import { defineModule } from '../framework/index.js';

export default defineModule({
    name: 'greeter',
    about: 'Says hello at every spawn',
    enabled: (config, profile) => config.greeter === true,
    setup(ctx) {
        ctx.at('spawn', () => ctx.bot.chat('Hello!'));
    },
});
```

| Key | Required | What it is |
|---|---|---|
| `name` | Yes | Lower case with underscores. Where one setting turns the module on, the setting's name |
| `about` | No | One line on what the module does, for the listing |
| `enabled(config, profile)` | No | Whether the module runs for this agent. Left out, it always runs |
| `shares` | No | Files of the module's folder that code outside it may import, besides `index.js` and `points.js` |
| `settings` | No | The settings (and keys of the profile) the module goes by for as long as it is set up. When one changes while the agent plays, the module is set up afresh: see "Settings That Change" |
| `follows` | No | The modules whose answer at a slot this one asks for once and keeps. When one of them is set up afresh, so is this one |
| `onlyWatches` | No | `true` for a module that has no part in anything the bot does, such as the browser view. A change of its settings is taken up in the middle of an action, where another module's waits for the end of it |
| `setup(ctx)` | Yes | Attaches the module. Runs when the agent starts, and again when a setting the module goes by changes (see "Settings That Change"). What it returns is kept as the module's handle |

The rules:

- **`setup` is not async.** All of an agent's modules are set up in the same tick the bot is made in,
  before its plugins load. What must wait is done at a lifetime.
- **A module that fails to set up stops the agent.** The error names the module. A module whose setting is
  on is never passed over: a missing guard is worse than a bot that does not start.
- **A manifest is checked when it is defined.** A key no module has (a misspelled `enabled`, say) is an
  error at load.
- **A module's folder is its own.** Code outside it imports its `index.js` (the manifest, and what the module
  offers as plain functions), its `points.js` (the slots, pipelines and registries it owns), and the files it
  names in `shares`: ones that keep nothing and set nothing up, such as what a setting means or what a block
  is. What a module wants of another's state it asks at a slot. `tests/framework/module_imports.test.js`
  keeps this for every module on the list.

## What `setup` Is Handed

| On `ctx` | What it is |
|---|---|
| `name` | The module's name |
| `agent`, `bot` | The agent and its bot. At setup the bot exists but its plugins are not loaded yet: `bot.chat`, `bot.dig` and the rest come at the `plugins` lifetime |
| `config`, `profile` | The settings and the agent's profile |
| `options` | What the host handed this one module (a test's folders, say). Empty in a normal start |
| `at(lifetime, fn)` | Calls `fn(ctx, ...)` when a lifetime comes |
| `provide(slot, value)`, `ask(slot)` | Answers a slot, and reads one: see "Slots" |
| `intercept(pipeline, band, fn)`, `observe(pipeline, fn)` | Stands in the way of something done, and watches how it ended: see "Pipelines" |
| `register(registry, entry, options)` | Adds a command or a mode: see "Registries" |
| `own(disposable)` | Has the kernel undo something of the module's own: a function, or an object with `dispose`, `stop` or `close` |
| `every(ms, fn)`, `after(ms, fn)` | A repeating timer and a single one, cleared by the kernel |
| `listen(emitter, event, fn)` | A listener on the bot or any emitter, removed by the kernel. The emitter's limit is raised by what the kernel holds, so Node's warning of a leak counts only the listeners nobody takes off |

**No module writes a teardown.** Everything attached through `ctx` belongs to the stretch it was attached
in, and the kernel undoes it, newest first, when the stretch ends.

**Facts, for what a module only needs to hear of.** Some parts of the agent tell what happened in them, where
it happens, on an emitter of their own (`src/utils/facts.js`), which a module hears through `listen`: the
agent system's `agent.agentSystem.events` (a directive started or ended, work stopped from outside the Brain or
ended for getting nowhere, a Brain tool's or a Task tool's result, a goal, a model reply not used), the
prompter's `agent.prompter.events`
(a conversation reply overtaken by a newer message), the history's `agent.history.events` (the memory summary
rewritten), the live settings' `agent.liveSettings.events` (settings that changed while the bot plays) and the modes' `modeSayingsOf(bot.modes)` from `src/agent/modes.js` (what a mode says). A fact
changes nothing, and a listener that throws never reaches the code that told it. Each emitter's comment lists
its facts. Where a module has to stand in the way of something, or keep context while it is done, it is a
pipeline instead. The training recorder (`src/agent/training/`) hears
all of them but a Task's `stalled` (work ended for getting nowhere), which the failure log (`src/agent/failure_log/`)
hears, and the live log (`src/agent/live_log/`) hears most of them.

## Lifetimes

A lifetime is a moment in the agent's life a module can attach at. The handler is given a `ctx` of its
own: what it attaches through that one lasts until the lifetime comes again.

| Lifetime | When | Comes |
|---|---|---|
| (setup) | The agent starts. The bot is made, its plugins are not loaded | Once, and again when the module is set up afresh |
| `plugins` | mineflayer has loaded its plugins, so the bot's methods exist | Once |
| `firstSpawn` | The bot first stands in the world | Once |
| `scope` | The bot is in another world or dimension than at the spawn before. Handed the scope's name | Each change |
| `spawn` | Every spawn, a respawn after a death included | Every time |
| `end` | Before the process exits. Handed why: `{ reason, code }` | Once |

- **At a spawn the order is** `firstSpawn` (the first time), `scope` (when it changed), then `spawn`.
- **A respawn is not a new scope.** What is built per world or dimension (a view of the land, a memory
  file) attaches at `scope` and is left alone by a death in the same place.
- **A repeating lifetime undoes the time before.** When `spawn` comes again, what every module attached
  at the last spawn is undone, the last module's first, and the handlers run again in order. A new `scope`
  first undoes what was attached at the old one's last spawn.
- **Handlers run in the modules' order** in `modules.js`, whenever they were attached.
- **A lifetime that has already come is handled at once.** A module set up on a bot that is already in
  the world gets its `plugins`, `firstSpawn`, `scope` and `spawn` handlers called as it attaches them.
  Modules set up together on such a bot (`runTogether`, for a test or a live scene) are told only once all
  are set up, lifetime by lifetime in the modules' order, as a real start tells them.
- **A handler that throws stops the agent,** like a failed setup. One the bot's events bring (a spawn, a change
  of world) stops it through its exit, so the history and the other modules' files are saved first.
- **Modules set up together are all set up, or none is.** When one fails, the ones set up with it are taken
  off again, and a module whose setup threw is forgotten, so the same call can be made again.
- **`end` is waited for.** Every handler is called at once, in order; the promises they return are waited
  for, up to 3 seconds, and the process exits after. The agent goes through it on every exit
  (`agent.exit`): a kick, a lost connection, `!restart`, a spawn that never came, and a stop asked by the
  MindServer or Ctrl-C. A module that reaches the exit again from its own end waits for the same exit.
- **`end` is told why.** Its handler is called `fn(ctx, { reason, code })`: `reason` is the shutdown message in
  words (a kick, a lost connection, `Stopped (SIGINT).`), and `code` the exit code. Either is `null` when it is
  not known, as for a process that dies of an uncaught error, which has only its code.
- **A process that goes any other way still calls `end`, and waits for nothing.** An uncaught error, or a
  `process.exit` that did not come through the agent's: the handlers are called as the process exits, and
  only what they do at once is done. So save synchronously at `end` if you can, as world memory does.

## Slots

A slot is **a question with one answer**. It is how one piece of code uses what another offers without
importing it, and how a module changes what stock code does.

```js
// The code that owns the question defines it, in its points.js:
export const STORER = defineSlot({ name: 'storer', about: 'Puts items away in the chests meant for them' });

// One module answers it:
ctx.provide(STORER, async (items, request) => { /* ... */ });

// Whoever needs the answer asks, with the bot or through its own ctx:
const storer = ask(bot, STORER);
if (storer) await storer(items, request);
```

- **A slot is an object,** made once with `defineSlot` and imported by both sides. A mistyped slot fails
  where it is imported. Two slots with the same name in one agent are an error.
- **The fallback is stock behavior.** With no provider, `ask` gives the slot's `fallback` (null unless the
  slot says otherwise), and so does a bot no kernel knows. The asker decides what the fallback means.
- **One provider.** A second module providing the same slot is an error that names both.
- **Ask when the answer is needed, not at setup.** Then the order modules are set up in never decides who
  sees whom. A module whose answer decides what it attaches (routing puts legs on the bot only under rules of
  sight that ask for them) asks at `plugins`, the first lifetime, which comes when every module is set up.
- **A provider may answer part,** where the slot has a `merge`: the answer is made whole from the fallback.
  The world queries work this way: fair play overrides what the bot may know and leaves the rest raw.
- **An answer lasts as long as the stretch it was given in.** Provided at setup, for the agent's life;
  provided at `scope`, until the bot changes world.

**What runs the code the model writes is the slot `CODE_RUNNER`** (`src/agent/action/points.js`). `!newAction`,
the `executeCode` tool and generated augments all get their runner from `codeRunnerFor(agent)`
(`src/agent/coder.js`), which asks it at every use. A runner has Mindcraft-CE's contract: `compile(src)` takes a
function expression, `(async (bot, ...inputs) => { ... })`, puts its stop checks in and returns `{ main, unwrap? }`;
`main(...inputs)` runs the code with the bot the runner hands out and plain values; `unwrap(thrown)` gives back the
value the code threw. Its `gives` lists what the code has in scope, a few words each, and the coding prompts name
that list where they say `$CODE_ENV`, so they promise what the runner in force has. With no answer (or `null`)
the code runs in Mindcraft-CE's sandbox, one per agent; an answer that throws turns code writing off, and its
words are told to the model before any model call. Fair play answers with its own runner
(`src/agent/fairplay/code_runner.js`).

**What a search or a "you have none" came up without may be something the bot remembers.** That is the slot `LAST_SEEN`, which
world memory answers and every skill and module asks through one helper, `youRemember(bot, what, options)`
(`src/agent/library/search_look.js`). It gives a sentence to put after one's own, or nothing. So no module words this itself:
[world-memory.md](world-memory.md#for-developers) says what can be asked.

A slot belongs in the `points.js` of whoever owns the question. `src/agent/library/points.js` holds the
ones the inherited skills ask ("is there another way to smelt?"); a module's own `points.js` holds what it
offers the others ("how do I put things away?"). Code outside a module may import its
`points.js`, its `index.js` and the files it names in `shares`.

## Pipelines

A pipeline is **something done, that modules stand in the way of**: a dig, a look, a chat message. Each
interceptor is handed the rest of the pipeline as `next`, and decides what becomes of the call.

```js
// The code that owns what is done defines the pipeline, in its points.js:
export const DIG = definePipeline({
    name: 'dig', about: 'Breaks a block', bands: ['protect', 'reach', 'aim'],
    method: { of: agent => agent.bot, name: 'dig', at: 'firstSpawn' },
});

// A module stands in a band:
ctx.intercept(DIG, 'reach', async (next, block, ...rest) => {
    if (tooFar(block)) throw new Refusal(`${block.name} is out of reach`);
    return await next(block, ...rest);
});

// And another only watches:
ctx.observe(DIG, ({ outcome, args, result, error }) => { /* 'done', 'refused' or 'threw' */ });
```

- **An interceptor may** pass the call on, change what goes in or what comes out, call `next` more than
  once (a turn of the head made in steps), or not call it at all.
- **The bands decide the order,** outermost first, and the pipeline's owner names them. A module attaches
  to a band and never names another module. Inside a band the order is the modules' order in `modules.js`.
- **Order never depends on when something was attached.** An interceptor taken off at a respawn and put on
  again is back where it was. A module's own interceptors of one band stand in the order its `setup` is
  written in: one attached in a lifetime handler stands where the `ctx.at` that attaches it is.
- **To refuse, throw a `Refusal`.** The pipeline's owner says what a refused call gives (`refused`): for a
  dig the refusal is thrown on, a chat message is dropped, turning on a locked mode answers `false`. Where
  refusals have such a shape, the interceptors outside the one that refused see the shape too, as the
  caller does.
- **A pipeline is sync or async,** as its owner says. An async one always answers with a promise, so an
  interceptor that throws before it waits for anything still arrives as a rejection.
- **A pipeline with a `method` runs whenever that method is called,** by anyone: the pathfinder and
  mineflayer's own code call `bot.dig` and `bot.look` too. The kernel puts **one** wrapper on the method, at
  the lifetime the method is there from, the first time a module intercepts it. An agent whose modules
  intercept nothing has an untouched bot.
- **A pipeline without one is run by the code that owns the call:** `run(agent, PIPELINE, base, ...args)`.
  With no kernel that is `base` alone.
- **Watch with `observe`, not with an interceptor that passes everything on.** An observer is told after
  the call has ended, with what the caller got, cannot change it, and one that throws is reported and stops
  nothing.
- **Nothing is put together at a call.** The interceptors become one function when they change.

**Every action is a pipeline too:** `ACTION` in `src/agent/action/points.js`, run by the agent's action runner
round each action, whoever starts it (a command, a mode, a reflex, an action resumed). A module that must
refuse the bot's acting stands in its `guard` band, and a refused action answers a `blocked` result with the
reason.

**Every call a model makes of a tool is a pipeline round that:** `TOOL_CALL` in `src/agent/commands/points.js`, run by
`carryOut` (`src/agent/commands/tool_call.js`) for the Task's tools, a single agent's and the Brain's, and by
`carryOutCommand` for a text model's commands. A module in its `review` band may give the call other arguments, answer
in its place, or keep it waiting; one that waits asks `how.stopped()` as it does, since a stop has nothing else to end
then. A query passes it too, which starts no action. A mode or a reflex never does, and goes on while a call waits.

**What a module adds to a result goes in the result the model reads:** `RESULT` in
`src/agent/turn/points.js`, run by `readByModel` (`src/agent/turn/result.js`) where a command's result goes
into the conversation and where a tool's result becomes the model's message. A result whose words code parses
again is not run through it: a building inspection's grid (`inspectBuilding`) is handed on as it is. It is not
the action pipeline, because an action's result is not always read: a mode's or a reflex's is thrown away.

**What a module has to tell the models in passing, it registers with `NEWS`** (`src/agent/turn/points.js`): a
furnace that is done, a place that has changed. It is no result's own, and nobody is woken for it. A note is handed
over once and told once to each reader, under what that one reads next (`withNews`, `src/agent/turn/result.js`): a
result for the Task or a bot with no Brain, the next message for the Brain. So the Brain hears what came up while it
was not asked, and neither hears anything twice. The Brain may come to a note minutes after the Task did, so what can
change by then is handed over as a function, asked as each reads it: a broken tool's line says what the bag has now, and
a furnace emptied since gives null and is not told. Of what the bot came across and what has changed there is a limit to a
call (`notes_per_call`), and the rarest and nearest go first (`src/agent/turn/news.js`). A note can carry words of an
answer that tell of the same thing already (`said`): who reads it right under those words is not told it.

**Every message that comes in is a pipeline as well:** `MESSAGE` in `src/agent/turn/points.js`, run once
where the message comes in: in `agent.receiveMessage` for a player's chat (translated, before it goes into
history or waits on the listen cooldown), and in `agent.handleMessage` for the rest (the system, the bot
itself, another bot). A module that answers a message itself, in place of the model (a grant or a leave to
hunt a player types, a waypoint shared from a map mod), stands in its `answer` band and answers `true` without
calling `next`: the message goes no further, into history or to the model. A module that only watches what
comes in observes it. Who the message is from is told one way for all of them, by `originOf`
(`src/agent/turn/origin.js`): a player, another bot, the bot itself, the system, or the MindServer page's user under
its default name, `ADMIN`, who is not in the game and so is neither a player nor the bot (`admin`).

**The agent's turn at a message is the pipeline `TURN`:** the model answering a message that is in history
(`agent.answerMessage`, which may run a listen cooldown after the message came in), or a command a player
typed or ran from the MindServer page (`agent.runUserCommand`). It lasts until whatever it led to is done.
Who is behind what the bot is doing now, a player who asked or the bot's own idea, is kept once for the agent
in its `turn` band, for every module that asks (`askerOf`, `src/agent/turn/asker.js`).

**What the bot says is the pipeline `REPLY`:** an answer routed to whoever it is for (`agent.routeResponse`), or
words said in open chat with no one named (`agent.openChat`, a mode's or a reflex's say). It answers where the
words went: open chat, another bot's conversation (which never reaches the game's chat, so `CHAT` does not see
it), or nowhere, when the bot is to be quiet.

**What the bot's body does is in `src/agent/body/points.js`:** its looks, digs, placing, clicks, hits,
movement keys, walks, meals, chat and modes, each a pipeline over mineflayer's own method, with a line on
what each band decides. A module that wants a say in any of them stands in a band there, and no module
replaces a method of the bot.

**What a route search asks is in `src/agent/library/route_search.js`:** the pathfinder's `Movements` is a class that
every search makes an object of, so its methods are no one bot's to wrap. That one file stands in for them on the class
and asks at the points of the bot the search is for, and no module puts anything on the class.

## Registries

A registry is a list the agent keeps that modules add entries to. There are five: the commands the model has,
the modes, which are what the bot does unasked, the tools of the Brain, which supervises in Brain mode, what the
MindServer page may ask of the bot, and who has something to tell the models in passing.

```js
import { COMMANDS } from '../commands/points.js';
import { MODES } from '../tick/points.js';

ctx.register(COMMANDS, { name: '!tidy', description: 'Tidies the chests nearby.', perform: asAction('tidy', tidy) }, { action: true });
ctx.register(MODES, { name: 'tidying', description: 'Tidies when idle.', interrupts: [], on: true, update }, { before: 'idle_staring' });
```

| Registry | Where | An entry's options |
|---|---|---|
| `COMMANDS` | `src/agent/commands/points.js` | `action: true` for a command that makes the bot do something (`asAction`, `src/agent/action/as_action.js`, makes its `perform` one of the bot's actions, with a `timeout` in minutes if it should have one). `replace: true` to take a name over from the command that has it. `withhold: true` takes the command of that name away from the agent (only its `name` is read); any number of modules may withhold one name, and a withhold wins over a command added over it |
| `MODES` | `src/agent/tick/points.js` | `before` or `after` names the mode it goes next to; the list's order is the modes' priority, tried from the top at every tick. `replace: true` to take a name over from the mode that has it, and its place when none is given |
| `PAGE_REQUESTS` | `src/agent/page/points.js` | None. `answer(agent, args)` answers data for the page, or throws why not; `state(agent)`, when there is one, is small data that goes with the bot's state each second a page is open |
| `BRAIN_TOOLS` | `src/agent/agents/points.js` | None. An entry with `ends: true` ends the Brain's turn. `covers(name, args)` says whether it does what a job's tool of that name does with these arguments: a Brain that calls that one is told of it. `perform(agent, args, { source, step, interrupted })` answers the words the Brain goes on from. Tools that come and go while the bot plays are one entry, `{ name, tools }` |
| `NEWS` | `src/agent/turn/points.js` | None. `fresh()` answers the notes that have come up since it was last asked (see "What a module has to tell the models in passing" above). `name` is for the log, and no name is taken: two entries may share one |

- **A module's entries are its own.** They leave the list when the module is taken off the agent, and what one
  had replaced is back.
- **A name is never taken by accident.** A name another entry holds is an error unless the module says
  `replace: true`, and one command may take a name over, not two.
- **The lists are settled when setup is over.** `register` is for a module's `setup`: at a lifetime, or later,
  it throws. The commands and their descriptions are part of what the model is told at the start of every
  request, which is kept the same from one request to the next.
- **A module's commands are its agent's.** Every agent has Mindcraft-CE's commands; what a module adds is there
  for the agent it was set up on, and for no other agent of the process. Read them with `getCommand(name,
  agent)` and `getCommands(agent)` (`src/agent/commands/index.js`); asked with no agent, those answer
  Mindcraft-CE's alone. A command the agent's `blocked_actions` names is left out of both, whoever added it.
  The MindServer page's command forms are built from the agent's own list, so a module's commands are on it.
- **So are its modes.** Each agent's mode controller (`agent.bot.modes`) starts with its own copy of
  Mindcraft-CE's modes, and a module's mode goes into the list of the agent it was set up on.
- `defineRegistry({ name, about, put })` makes one: `put({ agent, by, kernel }, entry, options)` adds the entry
  and returns the function that takes it out again. A list kept for each agent is kept by `kernel`, which
  `kernelOf(agent)` finds again.

## The Loops, and Where a Module Stands in Them

An agent runs three loops. Each line below is a step of one, the point a module stands at there, and the
code that runs the point.

```text
THE TURN: a message comes in, and the model answers it
  a line of open chat          OPEN_CHAT                       the agent's chat listener
  a message comes in           MESSAGE   answer                agent.receiveMessage, agent.handleMessage
  the agent takes its turn     TURN      turn                  agent.answerMessage, agent.runUserCommand
  the model is asked           COMMANDS, BRAIN_TOOLS           the commands it is told of, and may call
    of all the tools           TOOL_OFFER                      which ones a job is offered
    what it is told            INSTRUCTIONS, SITUATION         the prompter: standing, and for this request
    the request goes out       MODEL_CALL record               prompter.requestTools, the usage meter
    its answer is counted      MODEL_USAGE count               the usage meter
  it calls a tool              TOOL_CALL review > record       carryOut, carryOutCommand
    the bot acts               ACTION    guard                 agent.actions.runAction
    the bot's body moves       LOOK, DIG, GOTO, CHAT, ...      mineflayer's own methods
    a stock skill asks         SMELT_WAY, WORLD_QUERIES, ...   "is there another way to do this?"
  the result is read           RESULT    hint                  readByModel
    and under it               NEWS                            withNews: for the Brain, its next message
  the bot says something       REPLY     words                 agent.routeResponse, agent.openChat
  ... and the model is asked again, until it calls nothing

THE TICK: what the bot does unasked
  every mode is tried          MODES                           in the list's order, from the top
  a mode acts                  ACTION    guard                 the same pipeline as a command's
  it cut an action short       tellOfInterruption              one rule for whether the model is told

THE LIFE: the bot's own moments
  plugins, firstSpawn, scope, spawn, end                       ctx.at(lifetime, fn)
```

- **A module stands at a point, and never in the loop's own code.** A feature that needs a say where no point
  is gets a point there, defined by the code that owns the step.
- **Anything of the bot's a module only listens to** (a sound, a chunk, a death) is `ctx.listen(bot, event, fn)`,
  and anything it does on a clock of its own is `ctx.every(ms, fn)`.

### Which Kind of Point

| The need | The kind | Made with |
|---|---|---|
| One answer to a question, with stock behavior when nobody answers | A slot | `defineSlot` |
| Something done, that several modules may refuse, change or watch | A pipeline | `definePipeline` |
| A list the modules add entries to | A registry | `defineRegistry` |
| A moment of the bot's life | A lifetime | `ctx.at` |

### Every Point

| Where | What is there |
|---|---|
| `src/agent/turn/points.js` | Pipelines `MESSAGE` (band `answer`), `TURN` (`turn`), `REPLY` (`words`) and `RESULT` (`hint`); the registry `NEWS`, who has something to tell the models in passing, once each; the slots `OPEN_CHAT`, whether a line of open chat is for this bot, and `ASKER` |
| `src/agent/points.js` | The slot `SAVED_PLACES`: where the places saved by name are kept (`!rememberHere`, the bot's last death), asked by the commands, the history and the agent system. World memory answers; with no answer, the agent's own bank |
| `src/agent/action/points.js` | The pipeline `ACTION`; the slot `CODE_RUNNER`: what runs the code the model writes, with Mindcraft-CE's `compile()` contract |
| `src/agent/commands/points.js` | The registry `COMMANDS`; the slot `TOOL_OFFER`: which tools a job is offered on native tools, and what a call to one of the module's own stands for; the pipeline `TOOL_CALL` (bands `review`, `record`): each call a model makes of a tool, until its result |
| `src/agent/page/points.js` | The registry `PAGE_REQUESTS`: what the MindServer page may ask of the bot |
| `src/agent/training/points.js` | Slots `RATE_CALL`, which rates a tool call in the run being recorded, asked by the live log, and `RUN_RECORD`, which writes an event of a module's own into that run |
| `src/agent/live_log/points.js` | The slot `LOG_LINE`: puts a line of a module's own in the live log |
| `src/agent/nights/points.js` | The slots `SHUT_IN`: whether the bot is shut in a shelter for the night; `HAS_BED`: whether it has a bed for one; `ASKER_RESTS`: whether whoever it is at work for has gone to rest themselves, which a helper answers for its lead; `SHUT_AGAIN`: shuts a shelter the bot has just opened and still stands in, which the run from a mob tries first; and `SAFE_PLACE`: gets the bot somewhere safe while no model can decide for it, which the usage limit asks for |
| `src/agent/locator/points.js` | The slot `OUT_OF_VIEW`: the players the bot knows of without seeing them, in words |
| `src/agent/player_looks/points.js` | The slot `PLAYER_LOOK`: where a player in view stands, which way they look, and at what, in words |
| `src/agent/agents/points.js` | The registries `BRAIN_TOOLS`: the tools the Brain has, and `WAKES`: what wakes the Brain of a bot with nothing to do; the slots `AFTER_DEATH`: what to do about a death, told to whoever decides what comes next, and `ONLY_ASKED`: whether the bot starts nothing by itself |
| `src/agent/vision/points.js` | The slot `VISION`: the agent's camera, asked by the look commands and native vision's tools |
| `src/agent/self_prompting/points.js` | The slot `SELF_PROMPTER`: the agent's own goal (`!goal`), asked by the turn, the conversations and the history |
| `src/agent/tick/points.js` | The registry `MODES`; slots `COMBAT_TAKEN`, which parts of Mindcraft-CE's combat decision a module answers itself, `SHIELD_BEARER`, whether a module raises the bot's shield, so the tick reflexes' arrow watch stands aside, `MEAL_TIME`, whether now is a time for a hurt bot to eat, `AFTER_WHOM`, which player a mob is after, `EDGE_HOLDER`, whether one holds the bot at an edge, so their edge guard does, and `IN_FLIGHT`, where something shot at the bot is by now, which the tick reflexes answer |
| `src/agent/topography/points.js` | The slot `MAP_SOURCE`: where the map's chunks come from when the ones the server sent may not be sent on, under rules of sight, or can't be read, on Bedrock. World memory answers; with no answer the map is sent nothing then |
| `src/agent/body/points.js` | Eyes: `LOOK`, `LOOK_AT`. Hands, on blocks: `DIG` (its outermost band, `lava`, shuts a hole onto lava before the dig ends), `PLACE_BLOCK`, `PLACE_BLOCK_WITH_OPTIONS`, `GENERIC_PLACE` (the click a placement comes down to), `ACTIVATE_BLOCK`, `OPEN_CONTAINER`, `OPEN_CHEST`, `OPEN_FURNACE`, `OPEN_BLOCK`. The held item: `ACTIVATE_ITEM` (bands `protect`, `hand`), `DEACTIVATE_ITEM` (`protect`, `hand`), `CONSUME` (`protect`, `hand`), where `hand` is the record of what the hand is busy with (`src/agent/hand.js`). Hands, in a window: `CLICK_WINDOW`, `TRANSFER`, `MOVE_SLOT_ITEM`, `PUT_AWAY`, `PUT_SELECTED_ITEM_RANGE`, and the container's own `WITHDRAW` and `DEPOSIT`. Hands, on mobs: `ATTACK`, `CHASE` (the combat plugin set on a mob), `ACTIVATE_ENTITY`, `ACTIVATE_ENTITY_AT`, `USE_ON`. The clicks and placements have a band `stand`, for a bot that is holding itself at an edge. Legs: `CONTROL`, `GOTO` (bands `leave`, for getting out of where the bot shut itself in, `look`, and `lava`, for a walk held while a hole onto lava is shut), `HARVEST_TOOL`, `EQUIP_FOR_BLOCK` (the tool for every other dig), and the slots `KEY_WALK`, `WALK_GLANCE`. `EAT` (bands `choose`, `moment`, `share`, `hand`): a meal the eating plugin starts. Voice: `CHAT`, `WHISPER`. Modes switched: `MODE_SWITCH`, `MODE_LOAD` |
| `src/agent/library/points.js` | Slots the inherited skills ask. A fight: `ATTACK_REACH`, `FACE_BEFORE_HIT`, `PATH_VERDICTS`, `MOB_RULE`. A meal: `MEAL_CHOICE`. A night: `BED_CHOICE`. Gathering: `DIG_DOWN_STAIRS`, `DIG_TOOL`, `DROP_LOOK`, `SEARCH_LOOK`, `LAST_KNOWN`, `LAST_SEEN`, `ROOM_MAKER`, `SMELT_WAY`. Chests: `CHEST_RULE`. A walk: `LAST_RESORTS`, `TRAVEL_GUIDE`, `LONG_WALK`, `MAP_ROUTE`, `ROUTE_MEMORY`, `PLAYER_SEEK`, `WAYS_TO_PLAYER`. A wait: `WAITING_LOOK`. Another bot: `HAND_OVER` |
| `src/agent/library/route_search.js` | What the pathfinder asks as it plans a route. The slot `ROUTE_CELLS`, what is in a cell, and the pipelines `ROUTE_STEPS` (band `legs`), the steps from it, `ROUTE_DIG` (`legs`, `protect`, `lava`), whether a block may be dug, `ROUTE_MOBS` (`legs`), where the mobs stand, and `PLACE_PRICE` (`sum`), what a place costs to walk through; and the slot `ROUTE_SPRINT`, whether a route may count on sprinting |
| `src/agent/legs/points.js` | The slot `LEGS`: the legs that plan the bot's routes over what it may know. Routing answers |
| `src/agent/library/world_queries.js` | The slot `WORLD_QUERIES`: every block and entity search of `world.js` |
| `src/agent/perception/points.js` | Slots `SIGHT_RULES`, `PERCEPTION`, `HEARING`; the pipeline `LOOK_ROUND` (bands `places`, `openings`), the lines a look round answers with after who is about and how the land lies |
| `src/agent/memory/points.js` | Slots: `WORLD_MEMORY`, world memory's handle, and what it asks the other modules: `WAY_PRICE`, `GIVEN_UP`, `BLOCK_OWNER`, `PLACEMENT_KIND`, `FIELD_OWNERS`, `CHEST_OWNERS` |
| `src/agent/neighbor/points.js` | The slot `PROTECTOR`: good-neighbor rules' say over whose blocks the bot may break, and in what words it refuses. Farming asks it and adds to it; collecting asks it why a block was left alone (`library/left_alone.js`) |
| `src/agent/addressing/points.js` | The slots `NEARNESS`: how near this bot is to someone who said something, which the MindServer asks for the other bots; and `HAD_ALREADY`: whether a line of open chat reached the bot in another way too, so that it is nothing it overheard |
| `src/agent/people/points.js` | The slot `PEOPLE`: the people the bot knows, and what they are to it |
| `src/agent/diary/points.js` | The slot `DIARY`: the bot's diary of the world it is in |
| `src/agent/storage/points.js` | Slots `STORER`, `FETCHER`, `OWN_CHESTS` |
| `src/agent/budget/points.js` | The slot `BUDGET_VOICE`: who says that a usage limit was reached, asked where a refused request would be told |
| `src/agent/death_recovery/points.js` | Slots `RESPAWN_BED`, the bed the bot comes back at when it dies, as far as it knows, `RECENT_DEATHS`, where it died lately and what killed it, and `LOST_THINGS`, what it was told to go back for after a death, and whether it is on its way |
| `src/models/points.js` | What the agent asks of models, each a pipeline: `INSTRUCTIONS` (bands `notes`, `character`), the standing instructions of a request, for each role; `SITUATION` (`memory`, `facts`), lines on how things stand, sent after the conversation for one request alone; `MODEL_CALL` (band `record`), each request a model is sent (the prompter's tool requests and every plain completion), until its answer; `MODEL_USAGE` (`count`), what the usage meter counts of each answer, inside the request it belongs to; `DECISION` (`record`), each typed decision asked of the decision service |

Each point's own file says what it is handed, what it answers, and what each band decides.
`tests/framework/points_catalog.test.js` keeps this table whole: a point that is defined and not listed here
fails it, and so does one listed that is gone.

## The Order

`src/agent/modules.js` lists the built-in modules. That order is the order of setup, of lifetime handlers,
and of everything two modules attach to the same place. Nothing is sorted and nothing is worked out from
what a module needs, so changing an order means changing that list.

In a pipeline the band comes first, and the list orders the modules inside a band.

Modules named in `extra_modules` come after the built-in ones, in the order named.

## Settings That Change

A setting can change while the agent plays (from the MindServer's page). `ctx.config` is always the settings as they
are, so what a module reads each time it needs it needs nothing more. What it reads once, as it is set up, it names:

```js
export default defineModule({
    name: 'farming',
    enabled: config => config.farming === true,
    settings: ['farming'],         // read at setup: a change of one sets the module up afresh
    follows: ['good_neighbor'],    // it asks good neighbor's slot once, at `plugins`, and keeps the answer
    setup,
});
```

- **`kernel.affectedBy(keys)`** names the modules a change reaches: those that name one of the keys, those whose
  `enabled` answers otherwise now, and those that follow one of these.
- **`kernel.renew(names)`** takes those off and sets them up again together, each in its own place in the order, as a
  start does. The agent ends up as a start with those settings would have it. When one fails, none of them is on, and
  whoever asked puts the settings back and asks again.
- **What a module holds goes with it,** as when it is taken off at the end: so it saves what is worth keeping in what
  it gives `ctx.own`. The others are left alone, and so is a goal under way, since self-prompting names no settings.
- **What a server says once is kept outside the modules it is for.** A module set up afresh hears only what comes after,
  so the bot's operator level, the mobs on a lead and the players on the locator bar are kept by `src/agent/told_once/`, which goes by no setting and
  listens from the start. A watch asked of it begins with what was said before.
- A module that names nothing is set up afresh only when its `enabled` answers otherwise.

`tests/framework/live_modules.test.js` checks both: that a module names what it reads as it is set up, and that a
change leaves what a start would.

A built-in module's setting also has a place in the forms of the MindServer's page: a section in
`src/mindcraft/public/settings_sections.js`, and an entry in `SETTING_NEEDS` there when it does nothing without another setting.

## Finding the Kernel

Code that is handed only the agent or the bot finds the kernel with `kernelOf(agentOrBot)`
(`src/agent/framework/index.js`). The kernel is kept in a map that file alone holds: **nothing reachable
by walking properties from the bot or the agent leads to it.** Code the model writes is handed the bot, and
must not be able to reach the kernel and detach a guard.

`kernel.describe()` lists what the kernel holds as plain text: the modules in order with whether each is
on, each lifetime with the modules attached at it, each slot with the module that answers it, each pipeline
with who stands in it, and each registry with what was added to it. The same setup always gives the same text, so two
listings can be compared line by line.

## By Hand: Tests, Live Scenes, a Host of Your Own

An agent started the usual way gets its modules from the list. A test or a live scene sets them up itself:

| Call | What it does |
|---|---|
| `runAlone(manifest, agent, options)` | Sets one module up on an agent, which gets a kernel if it has none. Answers the module's handle, or null when its settings leave it off |
| `runTogether(manifests, agent, options)` | Sets several up together, as a start does: on a bot already in the world, each is told of the world only once all are set up |
| `installX(agent, options)` | Each module's own installer (`installFairPlay`, `installWorldMemory`, `installSmelting`, ...): that module alone, through `runAlone`. `installFairPlay` is fair play alone, with no world memory and no routing |
| `fairPlayAsAtStart(agent, options)` | Fair play as a start sets it up: `runTogether([worldMemory, fairPlay, routing], agent, options)`, with world memory (the two share one perception) and routing (`tests/helpers/fair_play_at_start.js`). On a bot already in the world this is the way to have both: memory opens the world the moment it is set up, under the rules of sight in force then, so memory set up before fair play is refused at fair play's spawn, with the reason |

`options.config` is the settings to go by, in place of `settings.js`. `tests/helpers/slots.js` answers a slot
for a test (`answer`, `silence`), and `tests/helpers/attach.js` sets up one piece of a module.

- **A kernel is one agent's.** Hand every call the same agent object: a bot whose kernel was made for another
  object (a helper handed the bot by itself, before the agent) refuses a module set up on the agent, since
  that module would be handed the other object as `ctx.agent`. Set the agent's modules up first, or make the
  agent object once and hand it to every call.
- **A host of its own ends the kernel before its process goes** (`kernelOf(agent).end()`), which is where a
  module makes its last save. An `Agent` does this on every way out.

## Your Own Modules

1. Make the folder `extra_modules/` at the repository's root. It is not committed.
2. Put a module in it: `extra_modules/<name>/index.js`, or a single file `extra_modules/<name>.js`, whose
   default export is a manifest as above. Import the framework from `../../src/agent/framework/index.js`
   (or `../src/...` from a single file).
3. Name it in `settings.js`: `"extra_modules": ["<name>"]`.

**The setting holds names, not paths.** An agent's settings arrive over the MindServer's socket, so a path
there would let whoever supplies them make the process import any file. A name with a slash or a dot in
front is refused, and a name with no file in the folder stops the agent.

`tests/framework/a_module_of_ones_own.test.js` is a whole module to start from: one made-up house rule that
answers a slot, answers a chat message itself, adds a command and a mode, refuses actions, adds a line to a
result the model reads, and keeps the bot from chatting, each through a point.

An extra module runs inside the agent's process with everything a built-in module can reach. Only put code
there that you would run yourself.

## Code Layout

| File | What it holds |
|---|---|
| `src/agent/modules.js` | The list, and how the agent starts and ends its modules |
| `src/agent/framework/index.js` | The framework's public face: what modules and hosts import |
| `src/agent/framework/module.js` | `defineModule`: the manifest and its checks |
| `src/agent/framework/points.js` | `defineSlot`, `definePipeline`, `defineRegistry`, `Refusal`: the kinds of point modules meet at |
| `src/agent/framework/kernel.js` | The kernel: setup, setting up afresh, lifetimes, slots, pipelines, the end, the listing, `kernelOf`, `ask`, `run` |
| `src/agent/framework/pipeline.js` | One pipeline's interceptors put together into one function |
| `src/agent/framework/alone.js` | `runAlone` and `runTogether`: one module, or several together, set up by hand on an agent, for a test or a live scene |
| `src/agent/framework/listeners.js` | Listeners the kernel holds, and room for them on their emitter |
| `src/agent/framework/scope.js` | Scopes: what is attached for a stretch, undone when it ends |
| `src/agent/framework/bot_lifetimes.js` | Reads the lifetimes off a mineflayer bot's events |
| `src/agent/framework/extra_modules.js` | Loads the modules named in `extra_modules` |
| `src/agent/points.js` | Where the agent's saved places are kept, and `savedPlacesOf`, which asks |
| `src/agent/body/points.js` | The pipelines over the bot's own methods, and what each band decides |
| `src/agent/body/planned_route.js` | `followPlannedRoute`: the route the pathfinder is walking, for as long as a module's `ctx` lasts |
| `src/agent/body/windows.js` | `runWindowMoves`: runs an open container's own withdraw and deposit through their pipelines |
| `src/agent/action/points.js` | The pipeline every action runs through, and what each band decides; and the slot for what runs the code the model writes |
| `src/agent/action/as_action.js` | `asAction`: makes a module's command one of the bot's actions |
| `src/agent/action/stuck_hold.js` | `stuckHolder`: holds the agent's stuck handling while a module's walk gets the bot unstuck by itself |
| `src/agent/commands/points.js`, `src/agent/tick/points.js`, `src/agent/agents/points.js`, `src/agent/page/points.js`, `src/agent/turn/points.js` | The registries: the commands the model has, the modes, the Brain's tools, what the MindServer page may ask, and who has something to tell in passing |
| `src/agent/turn/points.js` | The pipelines of a turn: a message that comes in, the agent's turn at it, what the bot says, and a result as the model reads it |
| `src/agent/turn/message.js`, `src/agent/turn/result.js`, `src/agent/turn/origin.js`, `src/agent/turn/asker.js` | `offerMessage`, `takeTurn` and `sayReply`, which run the message's, the turn's and the reply's pipelines; `readByModel`, which runs the result's, and `withNews`, which puts the news under what a model reads next; who a message is from; who is behind what the bot is doing |
| `src/agent/turn/news.js` | What has come up and who has read it: the lines each of the models has still to be told (`newsFor`) |
| `src/agent/turn/interruption.js` | `tellOfInterruption`: whether the model is told that a mode or a reflex cut its action short, and in what words |
| `src/agent/perception/points.js` | What the bot may know: the rules of sight in force, what it perceives and what it hears, answered by fair play (and by world memory, for what it perceives) |
| `src/agent/topography/points.js`, `src/agent/topography/chunk_source.js` | The map feed's question to the modules, and `chunkSourceFor`, which settles which chunks an agent's map is fed |
| `src/agent/memory/points.js` | World memory's handle, for the modules that ask what the bot remembers |
| `src/models/points.js`, `src/models/model_call.js` | The pipelines round what the agent asks of models, and `callModel` and `askDecision`, which the prompter, the usage meter and the decision service run them with |
| `src/agent/commands/tool_call.js` | `carryOut` and `carryOutCommand`, which run a model's tool calls and text commands through `TOOL_CALL` |
| `src/utils/facts.js` | `Facts`: an emitter on which a part of the agent tells what happened in it, for modules that listen |
| `tests/framework/` | The tests of all of the above, the guard on what is imported of a module, the list of every point kept whole, and one module of every kind of point on an agent (`a_module_of_ones_own.test.js`) |
| `tests/body/`, `tests/action/`, `tests/turn/` | The order of the modules' pieces in the body's pipelines, together on one bot; the action pipeline on the real runner; the turn's pipelines, and who is being answered |
| `tests/helpers/slots.js`, `tests/helpers/attach.js`, `tests/helpers/actions.js`, `tests/helpers/vision.js`, `tests/helpers/tick_reflexes.js` | For a test: answers a slot or leaves a module's answer out, sets one piece of a module up, stands in for the action runner, gives its agent the vision module without a camera that draws, or sets the tick reflexes up on a bot that has no agent |
