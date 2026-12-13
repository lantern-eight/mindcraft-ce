// SPDX-License-Identifier: CC0-1.0
// The kernel: what an agent's modules attach through.
//
// One is made per agent. It sets up each module in the order it is given them, tells them when the moments of
// the agent's life come (its lifetimes), undoes what they attached when the stretch it was attached for ends, and
// lists all of it. It knows nothing about Minecraft: when a lifetime comes is told to it from outside
// (bot_lifetimes.js for a bot).
import { createScope } from './scope.js';
import { defineModule } from './module.js';

/**
 * The moments of an agent's life a module can attach at, besides its own setup (which runs once, when the agent
 * starts). One that repeats undoes, each time it comes, what was attached the time before. A spawn belongs to
 * the scope it happens in: when a new scope comes, the spawn in it is still to come.
 */
export const LIFETIMES = Object.freeze({
    plugins: Object.freeze({ repeats: false, about: "once, when the bot's plugins are loaded and its methods exist" }),
    firstSpawn: Object.freeze({ repeats: false, about: 'once, when the bot first stands in the world' }),
    scope: Object.freeze({ repeats: true, holds: 'spawn', about: 'each time the bot is in another world or dimension than before' }),
    spawn: Object.freeze({ repeats: true, about: 'every spawn, a respawn after a death included' }),
    end: Object.freeze({ repeats: false, about: 'before the process exits; waited for, up to a deadline' }),
});

// Held here and nowhere else: nothing that can be reached by walking properties from a bot or an agent leads to
// its kernel, so code handed the bot (what the model writes) cannot find it.
const kernels = new WeakMap();

/**
 * The kernel of an agent, or of its bot.
 * @param {object} agentOrBot
 * @returns {object|null}
 */
export function kernelOf(agentOrBot) {
    return (agentOrBot && kernels.get(agentOrBot)) ?? null;
}

/**
 * A kernel for one agent.
 * @param {object} [options]
 * @param {object} [options.agent] - the agent the modules are for; `ctx.agent`
 * @param {object} [options.config] - the settings; `ctx.config`, and what a module's `enabled` is asked with
 * @param {object} [options.profile] - the agent's profile; `ctx.profile`
 * @param {(error: Error) => void} [options.onFailure] - told when a lifetime handler's promise rejects. Left out,
 *   the error is thrown again, which stops the process: a module that failed is never passed over
 * @param {{log: Function, warn: Function, error: Function}} [options.log]
 */
export function createKernel({ agent = null, config = {}, profile = {}, onFailure = error => { throw error; }, log = console } = {}) {
    const root = createScope({ onError: error => log.error('[framework] Undoing something failed:', error) });
    /** The modules, in the order they were added. */
    const records = [];
    /** Lifetime name -> the handlers attached at it. */
    const handlers = Object.fromEntries(Object.keys(LIFETIMES).map(name => [name, []]));
    /** Lifetime name -> what it was last entered with. A handler attached after that is called at once. */
    const entered = new Map();
    let sequence = 0;
    let ending = null;

    const inOrder = list => [...list].sort((a, b) => a.record.index - b.record.index || a.sequence - b.sequence);
    const failure = (record, doing, error) =>
        Object.assign(new Error(`Module "${record.name}" failed ${doing}: ${error?.message ?? error}`, { cause: error }), { module: record.name });

    /** Calls one handler for a lifetime that has come, in a scope of its own. */
    function call(handler, lifetime, args) {
        handler.life = handler.owner.child();
        let result;
        try { result = handler.fn(makeCtx(handler.record, handler.life), ...args); }
        catch (error) { throw failure(handler.record, `at "${lifetime}"`, error); }
        if (typeof result?.then === 'function') result.then(null, error => onFailure(failure(handler.record, `at "${lifetime}"`, error)));
    }

    /** What a module is handed: the agent, and the ways to attach to it. Everything attached is held by `scope`. */
    function makeCtx(record, scope) {
        return {
            name: record.name,
            agent, config, profile,
            options: record.options,
            get bot() { return agent?.bot ?? null; },
            /** Has the kernel undo `disposable` when this stretch ends: a function, or an object with dispose, stop or close. */
            own: disposable => scope.own(disposable),
            /** Calls `fn` every `ms` milliseconds until this stretch ends. */
            every(ms, fn) {
                const timer = setInterval(fn, ms);
                scope.own(() => clearInterval(timer));
                return timer;
            },
            /** Calls `fn` once, `ms` milliseconds from now, unless this stretch ends first. */
            after(ms, fn) {
                const timer = setTimeout(fn, ms);
                scope.own(() => clearTimeout(timer));
                return timer;
            },
            /** Listens to `event` on an emitter (the bot, say) until this stretch ends. */
            listen(emitter, event, fn) {
                emitter.on(event, fn);
                scope.own(() => emitter.removeListener(event, fn));
            },
            /**
             * Calls `fn(ctx, ...args)` when a lifetime comes, with a `ctx` of that stretch: what it attaches is
             * undone when the lifetime comes again, or when the stretch `at` was called in ends. A lifetime that
             * has already come is handled at once.
             */
            at(lifetime, fn) {
                if (!LIFETIMES[lifetime]) throw new Error(`Module "${record.name}": no lifetime is called "${lifetime}" (there are: ${Object.keys(LIFETIMES).join(', ')})`);
                if (typeof fn !== 'function') throw new TypeError(`Module "${record.name}": at("${lifetime}") needs a function`);
                const handler = { record, sequence: sequence++, fn, owner: scope, life: null };
                handlers[lifetime].push(handler);
                scope.own(() => { handlers[lifetime] = handlers[lifetime].filter(held => held !== handler); });
                if (lifetime !== 'end' && entered.has(lifetime)) call(handler, lifetime, entered.get(lifetime));
            },
        };
    }

    const kernel = {
        /**
         * Adds one module and, when it is enabled for this agent, sets it up. A setup that throws stops here, with
         * the module's name in the error and whatever it had attached undone.
         * @param {import('./module.js').Manifest} manifest
         * @param {object} [options] - handed to the module as `ctx.options` (a test's folders, say)
         * @returns {{name: string, on: boolean, handle: any}}
         */
        add(manifest, options = {}) {
            manifest = defineModule(manifest);
            if (ending) throw new Error(`Module "${manifest.name}" cannot be added to an agent that is ending`);
            if (records.some(record => record.name === manifest.name)) throw new Error(`Two modules are called "${manifest.name}"`);
            const record = { name: manifest.name, manifest, index: records.length, options, on: false, handle: null, scope: null };
            records.push(record);
            record.on = manifest.enabled ? !!manifest.enabled(config, profile) : true;
            if (!record.on) return kernel.module(record.name);
            record.scope = root.child();
            try {
                record.handle = manifest.setup(makeCtx(record, record.scope));
                if (typeof record.handle?.then === 'function') throw new Error('setup(ctx) returned a promise; set up at once, and do what must wait at a lifetime');
            } catch (error) {
                record.scope.end();
                record.on = false;
                throw failure(record, 'to set up', error);
            }
            return kernel.module(record.name);
        },

        /**
         * Adds the modules in the order given, which is the order everything of theirs runs in.
         * @param {import('./module.js').Manifest[]} manifests
         * @param {object} [options]
         * @param {Object<string, object>} [options.options] - `ctx.options` for the modules named
         */
        load(manifests, { options = {} } = {}) {
            for (const manifest of manifests) kernel.add(manifest, options[manifest?.name]);
            return kernel;
        },

        /** Makes `kernelOf(target)` answer this kernel: called with the bot once the agent has one. */
        bind(target) {
            kernels.set(target, kernel);
            root.own(() => { if (kernels.get(target) === kernel) kernels.delete(target); });
            return kernel;
        },

        /**
         * Says a lifetime has come: its handlers are called in the modules' order. One that comes once is only
         * taken the first time; one that repeats first undoes what was attached the time before.
         * @param {string} lifetime - any but "end", which has `end()`
         * @returns {boolean} whether the handlers were called
         */
        enter(lifetime, ...args) {
            if (!LIFETIMES[lifetime] || lifetime === 'end') throw new Error(`"${lifetime}" is not a lifetime that can be entered`);
            if (ending || root.ended) return false;
            if (entered.has(lifetime) && !LIFETIMES[lifetime].repeats) return false;
            entered.set(lifetime, args);
            // A handler attached in the new stretch for the lifetime it holds waits for that one to come.
            if (LIFETIMES[lifetime].holds) entered.delete(LIFETIMES[lifetime].holds);
            const due = inOrder(handlers[lifetime]);
            for (let i = due.length - 1; i >= 0; i--) due[i].life?.end();
            for (const handler of due) {
                // One removed by an earlier handler of this round is not called.
                if (handlers[lifetime].includes(handler)) call(handler, lifetime, args);
            }
            return true;
        },

        /** Whether a lifetime has come. */
        entered: lifetime => entered.has(lifetime),

        /**
         * The end: every module's "end" handler is called, in order and at once, and the promises they return are
         * waited for, up to a deadline. Call it before the process exits. A handler that fails is reported and
         * does not stop the others. A second call returns the first one's promise.
         * @param {object} [options]
         * @param {number} [options.deadlineMs]
         * @returns {Promise<{late: string[]}>} the modules that had not finished at the deadline
         */
        end({ deadlineMs = 3000 } = {}) {
            if (ending) return ending;
            const pending = new Map();
            for (const handler of inOrder(handlers.end)) {
                const { record } = handler;
                try {
                    const result = handler.fn(makeCtx(record, handler.owner));
                    if (typeof result?.then !== 'function') continue;
                    const waited = Promise.resolve(result).then(null, error => log.error(`[framework] ${failure(record, 'at "end"', error).message}`))
                        .then(() => pending.delete(waited));
                    pending.set(waited, record.name);
                } catch (error) {
                    log.error(`[framework] ${failure(record, 'at "end"', error).message}`);
                }
            }
            ending = (async () => {
                let timer = null;
                const deadline = new Promise(resolve => { timer = setTimeout(resolve, deadlineMs); });
                await Promise.race([Promise.all(pending.keys()), deadline]);
                clearTimeout(timer);
                const late = [...new Set(pending.values())];
                if (late.length) log.warn(`[framework] Not finished ${deadlineMs} ms after the end was called: ${late.join(', ')}`);
                return { late };
            })();
            return ending;
        },

        /** Undoes everything every module attached, the last module's first. For a host that outlives its agent (a test). */
        dispose() {
            root.end();
        },

        /** One module as the kernel knows it, or null. */
        module(name) {
            const record = records.find(held => held.name === name);
            return record ? { name: record.name, on: record.on, handle: record.handle } : null;
        },

        /** The modules, in order. */
        get modules() { return records.map(record => kernel.module(record.name)); },

        /**
         * Everything the kernel holds, as text that reads the same for the same setup: the modules in order with
         * whether each is on, then each lifetime with the modules attached at it.
         */
        describe() {
            const width = Math.max(0, ...records.map(record => record.name.length), ...Object.keys(LIFETIMES).map(name => name.length));
            const lines = ['# Modules, in order'];
            for (const record of records) lines.push(`${record.name.padEnd(width)}  ${record.on ? 'on' : 'off'}`);
            lines.push('', '# Lifetimes');
            for (const lifetime of Object.keys(LIFETIMES)) {
                const names = [...new Set(inOrder(handlers[lifetime]).map(handler => handler.record.name))];
                lines.push(`${lifetime.padEnd(width)}  ${names.join(', ') || '-'}`);
            }
            return lines.join('\n') + '\n';
        },
    };
    if (agent && typeof agent === 'object') kernel.bind(agent);
    return kernel;
}
