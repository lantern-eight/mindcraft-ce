// SPDX-License-Identifier: CC0-1.0
// The agent's modules under settings that change while it plays: each says what it goes by, and one set up afresh leaves
// the agent as a start with those settings would.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODULES } from '../../src/agent/modules.js';
import { defineModule, kernelOf } from '../../src/agent/framework/index.js';
import { moduleListing, wholeModuleAgent } from '../helpers/whole_module_agent.js';
import { tempDir } from '../helpers/temp_dir.js';

for (const method of ['log', 'warn']) console[method] = () => {};
process.chdir(tempDir('live-modules-')); // the modules' files go under the working folder

/** A module's manifest with its `setup` handed a `ctx` of the test's: `over(ctx)` gives what stands in place of what. */
const withCtx = (manifest, over) => {
    const wrap = ctx => Object.create(ctx, Object.fromEntries(Object.entries(over(ctx)).map(([key, value]) => [key, { value }])));
    return defineModule({ ...manifest, setup: ctx => manifest.setup(wrap(ctx)) });
};
// The real camera draws with the graphics card, and the real view fetches what it draws with.
const STAND_INS = { vision: { interpreter: () => ({ close() {} }) }, render_bot_view: { open: () => Promise.resolve({ close() {} }), report() {} } };
const LIST = MODULES.map(module => (STAND_INS[module.name]
    ? withCtx(module, ctx => ({ options: { ...ctx.options, ...STAND_INS[module.name] } })) : module));

// What a module reads as it is set up and hears of again when it changes (the keys a trace must never hold).
const HEARD_OF = { training: ['decisions'] };
// What a running bot does not change: what waits for a restart or is read at a start, and the task it is given.
const spec = JSON.parse(readFileSync(new URL('../../src/mindcraft/public/settings_spec.json', import.meta.url), 'utf8'));
const STAYS = [...Object.keys(spec).filter(key => key !== 'profile' && spec[key].applies !== 'live'), 'task'];

test('a module names every setting it reads as it is set up, and follows every module whose answer it asks for then', () => {
    const missing = [];
    let settingUp = null; // the module whose setup, or handler of a lifetime, is running
    const providers = new Map();
    const during = (name, fn) => { const before = settingUp; settingUp = name; try { return fn(); } finally { settingUp = before; } };
    // Reading them all at once (a copy of the settings under the profile's) names none, and passes here: the test of what
    // a change leaves behind is the one that finds a setting missing then.
    const watched = (config, module) => new Proxy(config, { get(target, key) {
        if (typeof key === 'string' && settingUp === module.name && !copying && !STAYS.includes(key) && !module.settings?.includes(key) && !HEARD_OF[module.name]?.includes(key)) missing.push(`${module.name} reads ${key}`);
        return target[key];
    }, ownKeys(target) { copying = true; queueMicrotask(() => { copying = false; }); return Reflect.ownKeys(target); } });
    let copying = false;
    const watchedCtx = (ctx, module) => Object.create(ctx, {
        config: { value: watched(ctx.config, module) },
        at: { value: (lifetime, fn) => ctx.at(lifetime, (life, ...args) => during(module.name, () => { copying = false; return fn(watchedCtx(life, module), ...args); })) },
        provide: { value: (slot, value) => { providers.set(slot.name, module.name); ctx.provide(slot, value); } },
    });
    const asked = [];
    const modules = LIST.map(module => defineModule({ ...module, setup: ctx => {
        const kernel = kernelOf(ctx.agent), { ask } = kernel;
        if (!kernel.watched) {
            kernel.watched = true;
            kernel.ask = slot => { if (settingUp) asked.push([settingUp, slot.name]); return ask(slot); };
        }
        copying = false;
        return during(module.name, () => module.setup(Object.create(watchedCtx(ctx, module), { ask: { value: slot => kernel.ask(slot) } })));
    } }));
    for (const config of [{}, { fair_play: 'off', allow_vision: true }, { world_memory: false }]) {
        const agent = wholeModuleAgent({ modules, config });
        for (const [name, slot] of asked.splice(0)) {
            const by = providers.get(slot);
            const module = LIST.find(each => each.name === name);
            // A module it never keeps the answer of is asked again each time, and one that is part of every agent never changes.
            if (by && by !== name && !module.follows?.includes(by) && MODULES.find(each => each.name === by).settings) missing.push(`${name} asks ${by} for ${slot}`);
        }
        agent.kernel.dispose();
        providers.clear();
    }
    assert.deepEqual([...new Set(missing)], [], 'name each in the manifest\'s settings or follows (docs/framework.md), or read it when it is needed');
});

const NEIGHBOR = { protect_builds: true, protect_chests: true, protect_animals: true, protect_players: true, close_gates: true, break_out: true, protected_areas: [] };
/** Changes of settings, each from the settings before it: a name for each, and what it sets. */
const CHANGES = [
    ...['farming', 'chest_sorting', 'store_and_fetch', 'stash_valuables', 'smelting', 'explore', 'trips', 'tool_care', 'stuck_recovery', 'threat_reflexes', 'world_memory', 'corridors',
        'owner_notes', 'goal_keeping', 'shared_projects', 'brain_lookups', 'situation', 'bag_changes', 'failure_log', 'short_tool_list', 'death_recovery', 'nights', 'sleep_by_itself', 'safety_back', 'defend_friends', 'run_log', 'live_log',
        'addressing', 'people', 'diary', 'wishes', 'quick_actions']
        .flatMap(key => [[`${key} off`, { [key]: false }], [`${key} on`, { [key]: true }]]),
    ['share_chests on', { share_chests: true }],
    ['share_chests off', { share_chests: false }],
    ['a helper', { agent_mode: 'helper' }],
    ['neither a companion nor a helper', { agent_mode: '' }],
    ['a companion', { agent_mode: 'companion' }],
    ['one good-neighbor rule off', { good_neighbor: { ...NEIGHBOR, protect_chests: false, protect_players: false } }],
    ['every good-neighbor rule off', { good_neighbor: { protect_builds: false, protect_chests: false, protect_animals: false, protect_players: false, close_gates: false } }],
    ['every good-neighbor rule on', { good_neighbor: NEIGHBOR }],
    ['the far view off', { corridors_custom: { far_view: false } }],
    ['fair play loosened', { fair_play: 'custom', fair_play_custom: { route_planning: 'all' } }],
    ['fair play loosened another way', { fair_play_custom: { sight: 'all' } }],
    ['fair play off', { fair_play: 'off' }],
    ['the camera on', { allow_vision: true }],
    ['memory off with fair play off', { world_memory: false }],
    ['fair play on', { fair_play: 'strict' }],
    ['memory on with fair play on', { world_memory: true }],
    ['the browser view on', { render_bot_view: true }],
    ['the browser view off', { render_bot_view: false }],
    ['training off', { training: { capture: false } }],
    ['training on', { training: { capture: true, rules: [] } }],
];

/** An agent with them all, taken down when its test ends, also one that fails: the modules' timers would keep the run waiting. */
function agentFor(t, options) {
    const agent = wholeModuleAgent({ modules: LIST, ...options });
    t.after(() => agent.kernel.dispose());
    return agent;
}

for (const inWorld of [true, false]) {
    test(`modules set up afresh ${inWorld ? 'on a bot in the world' : 'before the bot has spawned'} leave what a start with those settings leaves`, async t => {
        const agent = agentFor(t, { inWorld });
        const { kernel, config } = agent;
        const spawn = one => { if (!inWorld) { one.bot.entity = spawn.entity; one.bot.emit('spawn'); } };
        spawn.entity = wholeModuleAgent({ modules: [] }).bot.entity;
        for (const [name, change] of CHANGES) {
            await t.test(name, t => {
                Object.assign(config, change);
                kernel.renew(kernel.affectedBy(Object.keys(change)));
                assert.equal(moduleListing(agent), moduleListing(agentFor(t, { inWorld, config: { ...config } })));
            });
        }
        spawn(agent);
        const fresh = agentFor(t, { inWorld, config: { ...config } });
        spawn(fresh);
        assert.equal(moduleListing(agent), moduleListing(fresh), 'and a bot that spawns afterwards is told as any is');
    });
}
