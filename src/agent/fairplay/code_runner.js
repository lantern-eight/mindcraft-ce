// SPDX-License-Identifier: CC0-1.0
// The fair-play code runner: where model-written code runs under fair play.
//
// Mindcraft-CE runs all model-written code (`!newAction`, `executeCode`, augments) through one runner per agent,
// `codeRunnerFor(agent)` in coder.js, whose `compile(src)` returns `{ main, unwrap }`. Its own runner is a
// sandbox over the real bot that keeps out what it lists as dangerous. Under fair play `codeRunnerFor` hands
// out this one instead, with the same contract. SES confines globals, not capabilities: whatever objects you
// hand in, the code can use. So containment here means handing in different objects:
//   bot     the fair facade (fair_bot.js), not mineflayer's bot
//   skills  CE's skills, re-bound so each call swaps the facade for the real bot inside
//   world   CE's world queries, re-bound the same way (fair once world.js uses the fair provider)
//   Vec3    the vector factory, hardened so code can't rewrite vector math the guards rely on
//   log, console.log   write to the real bot's action output
// No agent, no process, no require/import, no timers. Every snippet gets a fresh compartment, so code
// can't leave something on a global for a later snippet to trip over.
//
// Code reaches the runner with a stop check at the top of every loop, put in where it is staged
// (src/agent/loop_guard.js), so a loop that never awaits still ends at the action's time limit
// (`code_timeout_mins`). What this does NOT give: protection from CPU-bound work that is not a loop, such as
// one huge built-in call; that needs a worker thread or process. Keep allow_insecure_coding off unless you
// need it.
import { lockdown, makeCompartment } from '../library/lockdown.js';
import { createFairBot } from './fair_bot.js';

/**
 * @param {object} options
 * @param {object} options.realBot - the mineflayer bot
 * @param {object} options.skills - the skills module (or a test double)
 * @param {object} options.world - the world module (or a test double)
 * @param {function} options.log - skills.log: (bot, message) => void
 * @param {function} options.Vec3 - the vec3 factory
 * @param {object} options.perception - see createFairBot
 * @param {function} [options.guard] - see createFairBot
 * @param {function} [options.chatGuard] - see createFairBot
 * @param {function} [options.isCheatOn] - () => boolean; skills refuse to run while it's true, as a
 *   backstop in case cheat mode got switched on despite the mode lock
 */
export function createCodeRunner({ realBot, skills, world, log, Vec3, perception, guard, chatGuard, isCheatOn = () => false }) {
    lockdown();
    const harden = globalThis.harden;
    // Freezing the vector factory and its prototype for everyone is deliberate: generated code receives
    // real Vec3 instances, and without this it could replace `distanceTo` and fool the reach guard.
    harden(Vec3);

    const facade = createFairBot(realBot, { Vec3, perception, guard, chatGuard });
    const { fairBot, toLive, toSafe } = facade;

    // The real bot when code passes the facade; live objects for snapshots; everything else unchanged.
    // A function argument (a predicate like `b => b.name === 'sand'`) is called by host code with live
    // blocks or entities, so it is wrapped to receive snapshots instead: otherwise it could stash a
    // live object and read it later.
    const toHostArg = arg => {
        if (arg === fairBot) return realBot;
        if (typeof arg === 'function') return (...values) => arg(...values.map(v => toSafe(v)));
        return toLive(arg);
    };

    /** Wraps every function in a module so generated code can call it with the facade and snapshots. */
    function rebind(module, { blockInCheatMode }) {
        const bound = {};
        for (const [name, fn] of Object.entries(module)) {
            if (typeof fn !== 'function') continue;
            bound[name] = (...args) => {
                if (blockInCheatMode && isCheatOn())
                    throw new Error('Skills are disabled while cheat mode is on; fair play forbids cheat mode.');
                const result = fn(...args.map(toHostArg));
                return result && typeof result.then === 'function' ? result.then(v => toSafe(v)) : toSafe(result);
            };
        }
        return bound;
    }

    const write = message => log(realBot, String(message));
    const endowments = harden({
        bot: fairBot,
        skills: rebind(skills, { blockInCheatMode: true }),
        world: rebind(world, { blockInCheatMode: false }),
        Vec3,
        log: (_bot, ...message) => write(message.join(' ')),
        console: { log: (...message) => write(message.join(' ')) },
    });

    /** Evaluates source that must produce a function, in a fresh compartment. */
    function compile(source) {
        const compartment = makeCompartment(endowments);
        const fn = compartment.evaluate(String(source));
        if (typeof fn !== 'function') throw new Error('Generated code must evaluate to a function.');
        return fn;
    }

    /**
     * CE's runner contract (coder.js): `src` evaluates to a function taking the bot and then plain values;
     * `main(...inputs)` runs it with the fair bot. Results come back as snapshots, and what the code throws
     * comes back as it was thrown, so `unwrap` has nothing to undo.
     */
    const runner = {
        compile(src) {
            const fn = compile(src);
            const main = async (...inputs) => {
                if (inputs.some(input => input !== null && (typeof input === 'object' || typeof input === 'function')))
                    throw new TypeError('Generated code takes only plain values as inputs.');
                return toSafe(await fn(fairBot, ...inputs));
            };
            return { main, unwrap: error => error };
        },
    };

    return { fairBot, endowments, compile, runner };
}
