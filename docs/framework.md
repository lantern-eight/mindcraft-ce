# The Framework: How Modules Attach to an Agent

Every feature this fork adds is a **module**: a folder under `src/agent/` with a manifest. An agent sets its
modules up through a **kernel**, which also tells them when the moments of the bot's life come and undoes
what they attached. This page is the contract between the two.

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
| `setup(ctx)` | Yes | Attaches the module. Runs once, when the agent starts. What it returns is kept as the module's handle |

The rules:

- **`setup` is not async.** All of an agent's modules are set up in the same tick the bot is made in,
  before its plugins load. What must wait is done at a lifetime.
- **A module that fails to set up stops the agent.** The error names the module. A module whose setting is
  on is never passed over: a missing guard is worse than a bot that does not start.
- **A manifest is checked when it is defined.** A key no module has (a misspelled `enabled`, say) is an
  error at load.

## What `setup` Is Handed

| On `ctx` | What it is |
|---|---|
| `name` | The module's name |
| `agent`, `bot` | The agent and its bot. At setup the bot exists but its plugins are not loaded yet: `bot.chat`, `bot.dig` and the rest come at the `plugins` lifetime |
| `config`, `profile` | The settings and the agent's profile |
| `options` | What the host handed this one module (a test's folders, say). Empty in a normal start |
| `at(lifetime, fn)` | Calls `fn(ctx, ...)` when a lifetime comes |
| `own(disposable)` | Has the kernel undo something of the module's own: a function, or an object with `dispose`, `stop` or `close` |
| `every(ms, fn)`, `after(ms, fn)` | A repeating timer and a single one, cleared by the kernel |
| `listen(emitter, event, fn)` | A listener on the bot or any emitter, removed by the kernel |

**No module writes a teardown.** Everything attached through `ctx` belongs to the stretch it was attached
in, and the kernel undoes it, newest first, when the stretch ends.

## Lifetimes

A lifetime is a moment in the agent's life a module can attach at. The handler is given a `ctx` of its
own: what it attaches through that one lasts until the lifetime comes again.

| Lifetime | When | Comes |
|---|---|---|
| (setup) | The agent starts. The bot is made, its plugins are not loaded | Once |
| `plugins` | mineflayer has loaded its plugins, so the bot's methods exist | Once |
| `firstSpawn` | The bot first stands in the world | Once |
| `scope` | The bot is in another world or dimension than at the spawn before. Handed the scope's name | Each change |
| `spawn` | Every spawn, a respawn after a death included | Every time |
| `end` | Before the process exits | Once |

- **At a spawn the order is** `firstSpawn` (the first time), `scope` (when it changed), then `spawn`.
- **A respawn is not a new scope.** What is built per world or dimension (a view of the land, a memory
  file) attaches at `scope` and is left alone by a death in the same place.
- **A repeating lifetime undoes the time before.** When `spawn` comes again, what every module attached
  at the last spawn is undone, the last module's first, and the handlers run again in order.
- **Handlers run in the modules' order** in `modules.js`, whenever they were attached.
- **A lifetime that has already come is handled at once.** A module set up on a bot that is already in
  the world gets its `plugins`, `firstSpawn`, `scope` and `spawn` handlers called as it attaches them.
- **A handler that throws stops the agent,** like a failed setup.
- **`end` is waited for.** Every handler is called at once, in order; the promises they return are waited
  for, up to 3 seconds, and the process exits after. The agent goes through it on every exit: a kick, a
  lost connection, `!restart`, a spawn that never came, and a stop asked by the MindServer or Ctrl-C.

## The Order

`src/agent/modules.js` lists the built-in modules. That order is the order of setup, of lifetime handlers,
and of everything two modules attach to the same place. Nothing is sorted and nothing is worked out from
what a module needs, so changing an order means changing that list.

Modules named in `extra_modules` come after the built-in ones, in the order named.

## Finding the Kernel

Code that is handed only the agent or the bot finds the kernel with `kernelOf(agentOrBot)`
(`src/agent/framework/index.js`). The kernel is kept in a map that file alone holds: **nothing reachable
by walking properties from the bot or the agent leads to it.** Code the model writes is handed the bot, and
must not be able to reach the kernel and detach a guard.

`kernel.describe()` lists what the kernel holds as plain text: the modules in order with whether each is
on, and each lifetime with the modules attached at it. The same setup always gives the same text, so two
listings can be compared line by line.

## Your Own Modules

1. Make the folder `extra_modules/` at the repository's root. It is not committed.
2. Put a module in it: `extra_modules/<name>/index.js`, or a single file `extra_modules/<name>.js`, whose
   default export is a manifest as above. Import the framework from `../../src/agent/framework/index.js`
   (or `../src/...` from a single file).
3. Name it in `settings.js`: `"extra_modules": ["<name>"]`.

**The setting holds names, not paths.** An agent's settings arrive over the MindServer's socket, so a path
there would let whoever supplies them make the process import any file. A name with a slash or a dot in
front is refused, and a name with no file in the folder stops the agent.

An extra module runs inside the agent's process with everything a built-in module can reach. Only put code
there that you would run yourself.

## Code Layout

| File | What it holds |
|---|---|
| `src/agent/modules.js` | The list, and how the agent starts and ends its modules |
| `src/agent/framework/index.js` | The framework's public face: what modules and hosts import |
| `src/agent/framework/module.js` | `defineModule`: the manifest and its checks |
| `src/agent/framework/kernel.js` | The kernel: setup, lifetimes, the end, the listing, `kernelOf` |
| `src/agent/framework/scope.js` | Scopes: what is attached for a stretch, undone when it ends |
| `src/agent/framework/bot_lifetimes.js` | Reads the lifetimes off a mineflayer bot's events |
| `src/agent/framework/extra_modules.js` | Loads the modules named in `extra_modules` |
| `tests/framework/` | The tests of all of the above |
