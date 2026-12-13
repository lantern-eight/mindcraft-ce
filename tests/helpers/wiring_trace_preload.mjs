// SPDX-License-Identifier: CC0-1.0
// Records who attaches what to a running agent, for tests/live/wiring_trace.js.
//
// Loaded into the agent's process ahead of its own code (`node --import`), it watches the three objects code
// attaches itself to: the bot, the agent and the agent's action runner, and with them the bot's mode
// controller, what its plugins hang on it (the pathfinder among them) and the pathfinder's Movements class. It
// writes a line for each:
//
//   - property set on them, with the file and line that set it, and whether a function took a function's place
//     (a method wrapped or replaced);
//   - listener added to the bot, with the file that added it;
//   - moment in the bot's start (plugins loaded, login, each spawn), so a set can be placed against them;
//   - listing of the agent's kernel a few seconds after a spawn, when it differs from the one before.
//
// The same set from the same line is written once, with a count kept in memory only. Nothing here changes what
// the agent does: every watched property reads and writes as it did.
//
// WIRING_TRACE_FILE names the file to write, one JSON object a line. Without it this file does nothing.
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = process.env.WIRING_TRACE_FILE;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const self = fileURLToPath(import.meta.url);
const inAgentProcess = /init_agent\.js$/.test(process.argv[1] ?? '');

let step = 0;
const seen = new Set();

/** The file and line that called into this file: the first frame of the stack that isn't this file or Node's own. */
function caller() {
    const lines = new Error().stack.split('\n').slice(1);
    for (const line of lines) {
        const match = line.match(/\(?((?:file:\/\/)?\/[^():]+):(\d+):\d+\)?$/);
        if (!match) continue;
        const file = match[1].startsWith('file://') ? fileURLToPath(match[1]) : match[1];
        if (file === self) continue;
        const relative = path.relative(root, file);
        const inModules = relative.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/);
        return inModules ? `node_modules/${inModules[1]}` : `${relative}:${match[2]}`;
    }
    return 'unknown';
}

function write(record) {
    const key = JSON.stringify(record);
    if (seen.has(key)) return;
    seen.add(key);
    appendFileSync(out, JSON.stringify({ step: ++step, ...record }) + '\n');
}

const kindOf = value => (typeof value === 'function' ? 'function' : value === null ? 'null' : typeof value);

/** Notes a set of `key` on the object called `label`. */
function noteSet(label, key, before, after) {
    if (typeof key !== 'string') return;
    write({ what: 'set', target: `${label}.${key}`, was: kindOf(before), now: kindOf(after), by: caller() });
}

/** Makes `key` on `object` a watched property holding `value`. */
function watch(object, label, key, value, onSet = null, enumerable = true) {
    let current = value;
    Object.defineProperty(object, key, {
        configurable: true, enumerable,
        get() { return current; },
        set(next) {
            noteSet(label, key, current, next);
            current = next;
            onSet?.(next);
        },
    });
}

/**
 * Watches every property of `object` from now on: the ones it has, the methods it takes from its class, and
 * any set later. `onSet` maps a key to a function called with each value set on it.
 */
function watchObject(object, label, onSet = {}) {
    for (const key of Object.getOwnPropertyNames(object)) {
        const held = Object.getOwnPropertyDescriptor(object, key);
        if (key === 'constructor' || held.get || held.set || !held.configurable) continue;
        watch(object, label, key, held.value, onSet[key], held.enumerable);
    }
    // Methods live on the class: a watched property on the object stands in front of each.
    for (let proto = Object.getPrototypeOf(object); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
        if (proto.constructor?.name === 'EventEmitter') break;
        for (const key of Object.getOwnPropertyNames(proto)) {
            if (key === 'constructor' || Object.hasOwn(object, key)) continue;
            const held = Object.getOwnPropertyDescriptor(proto, key);
            if (typeof held.value === 'function') watch(object, label, key, held.value, onSet[key]);
        }
    }
    // A property the object doesn't have yet is set through its prototypes, so one that sees every set is put
    // at the head of them.
    const catcher = new Proxy(Object.getPrototypeOf(object), {
        set(target, key, value, receiver) {
            if (receiver !== object || typeof key !== 'string') return Reflect.set(target, key, value, receiver);
            noteSet(label, key, undefined, value);
            watch(object, label, key, value, onSet[key]);
            onSet[key]?.(value);
            return true;
        },
    });
    Object.setPrototypeOf(object, catcher);
}

function watchBot(bot) {
    const plainOn = bot.on;
    // The mode controller and what the plugins hang on the bot are watched too, from when the bot gets them.
    const inner = name => value => { if (value && typeof value === 'object') watchObject(value, `bot.${name}`); };
    watchObject(bot, 'bot', Object.fromEntries(['modes', 'pathfinder', 'collectBlock', 'pvp', 'autoEat'].map(name => [name, inner(name)])));
    for (const name of ['on', 'once', 'prependListener', 'prependOnceListener']) {
        const add = bot[name];
        // Defined, not set, so the watch above doesn't count it.
        Object.defineProperty(bot, name, {
            configurable: true, enumerable: false, writable: true,
            value(event, listener) {
                if (typeof event === 'string') write({ what: 'listener', event, how: name, by: caller() });
                return add.call(this, event, listener);
            },
        });
    }
    const mark = moment => write({ what: 'moment', moment });
    plainOn.call(bot, 'inject_allowed', () => mark('plugins loaded'));
    plainOn.call(bot, 'login', () => mark('login'));
    let spawns = 0;
    plainOn.call(bot, 'spawn', () => {
        mark(`spawn ${++spawns}`);
        // What the kernel holds once this spawn's handlers have run (docs/framework.md): the modules, and who
        // stands where at each point. The same listing as the spawn before is written once.
        setTimeout(() => {
            const kernel = kernelOf()?.(bot);
            if (kernel) write({ what: 'kernel', text: kernel.describe() });
        }, 3000).unref();
    });
    mark('bot created');
}

/** The framework's `kernelOf`, reached for only once the agent's own code has long been loaded. */
let kernelOf = () => null;

if (out && inAgentProcess) {
    // The bot: mineflayer's createBot is swapped for one that watches what it returns. It is swapped through
    // `require`, before any `import` of mineflayer reads its exports.
    const require = createRequire(import.meta.url);
    const mineflayer = require('mineflayer');
    const createBot = mineflayer.createBot;
    mineflayer.createBot = function (...args) {
        const bot = createBot.apply(this, args);
        watchBot(bot);
        watchAgent();
        return bot;
    };
    // The agent and its action runner, from the moment the agent makes its bot, which is before anything is
    // attached to either. The agent's own code is only reached for then, when it has long been loaded: loading
    // it from here would run it before the process has its settings.
    const watchAgent = () => {
        const agent = require('../../src/agent/mindserver_proxy.js').serverProxy.agent;
        if (!agent) return;
        watchObject(agent, 'agent');
        if (agent.actions) watchObject(agent.actions, 'agent.actions');
    };


    kernelOf = () => require('../../src/agent/framework/kernel.js').kernelOf;

    // The pathfinder's Movements class, which route planning is changed through.
    watchObject(require('mineflayer-pathfinder').Movements.prototype, 'Movements.prototype');
}
