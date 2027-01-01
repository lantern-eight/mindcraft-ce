// SPDX-License-Identifier: CC0-1.0
// The agent's list of modules, and how the agent starts and ends them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent } from '../../src/agent/agent.js';
import { MODULES, listModules, startModules, endModules } from '../../src/agent/modules.js';
import { createKernel, kernelOf } from '../../src/agent/framework/index.js';
import { tempDir } from '../helpers/temp_dir.js';
import { startTickPhase } from '../../src/utils/tick.js';

const quiet = { log() {}, warn() {}, error() {} };
/** Settings with every module off. */
const ALL_OFF = { fair_play: 'off', world_memory: false, corridors: false, chest_sorting: false, stash_valuables: false, threat_reflexes: false, smelting: false,
    good_neighbor: { protect_builds: false, protect_players: false, protect_animals: false, protect_chests: false, close_gates: false }, explore: false, find_players: false, player_looks: false, hand_overs: false, farming: false, build_plans: false, stuck_recovery: false, tool_care: false, trips: false, situation: false, brain_lookups: false, past_talk: false, goal_keeping: false, shared_projects: false, owner_notes: false, agent_mode: false, bag_changes: false, failure_log: false, run_log: false, live_log: false, nights: false, safety_back: false, defend_friends: false, death_recovery: false };

test('the modules are listed in the order they are set up in', () => {
    assert.deepEqual(MODULES.map(module => module.name), ['told_once', 'self_prompting', 'vision', 'tick_reflexes', 'world_memory', 'fair_play', 'routing',
        'chest_sorting', 'stash_valuables', 'threat_reflexes', 'smelting', 'good_neighbor', 'explore', 'farming', 'build_plans', 'stuck_recovery', 'tool_care', 'trips', 'owner_notes', 'goal_keeping', 'past_talk','shared_projects', 'brain_lookups', 'situation', 'find_players', 'player_looks', 'hand_overs', 'bag_changes', 'failure_log', 'short_tool_list', 'usage_budget', 'death_recovery', 'nights', 'safety_back', 'defend_friends', 'character', 'addressing', 'teamwork', 'people', 'diary', 'wishes', 'quick_actions', 'page_controls', 'render_bot_view', 'run_log', 'live_log', 'training']);
    for (const module of MODULES) assert.ok(Object.isFrozen(module) && module.about, `${module.name} is a checked manifest that says what it does`);
});

test('each of the fork\'s modules is off until its setting turns it on, and Mindcraft-CE\'s are on', () => {
    const on = config => MODULES.filter(module => !module.enabled || module.enabled(config, {})).map(module => module.name);
    const inOrder = names => names.sort((a, b) => MODULES.findIndex(m => m.name === a) - MODULES.findIndex(m => m.name === b));
    // Self-prompting and the tick reflexes are Mindcraft-CE's own, on as they always were. Routing is always set
    // up: it routes long walks over the map whenever the map is on. So is what speaks of the usage limits, since one can be
    // set while the bot plays, what keeps the things the server says once, and what a helper and its lead say to each other,
    // which goes by a helper's profile.
    const always = ['told_once', 'self_prompting', 'tick_reflexes', 'routing', 'usage_budget', 'teamwork', 'page_controls'];
    assert.deepEqual(on(ALL_OFF), always);
    assert.deepEqual(on({}), always);
    for (const key of ['world_memory', 'chest_sorting', 'stash_valuables', 'threat_reflexes', 'smelting', 'explore', 'find_players', 'player_looks', 'hand_overs', 'farming', 'build_plans', 'stuck_recovery', 'tool_care', 'trips', 'owner_notes', 'goal_keeping', 'shared_projects', 'addressing', 'past_talk', 'brain_lookups', 'situation', 'quick_actions', 'bag_changes', 'failure_log', 'short_tool_list', 'run_log', 'live_log', 'death_recovery', 'nights', 'safety_back', 'render_bot_view'])
        assert.deepEqual(on({ ...ALL_OFF, [key]: true }), inOrder([...always, key]));
    assert.deepEqual(on({ ...ALL_OFF, fair_play: 'strict' }), inOrder([...always, 'fair_play']));
    assert.deepEqual(on({ ...ALL_OFF, agent_mode: 'helper' }), inOrder([...always, 'character']));
    assert.deepEqual(on({ ...ALL_OFF, defend_friends: true }), always);
    for (const agent_mode of ['companion', 'helper']) assert.deepEqual(on({ ...ALL_OFF, defend_friends: true, agent_mode }), inOrder([...always, 'defend_friends', 'character']));
    // Only a companion gets to know people, keeps a diary and has wishes.
    for (const key of ['people', 'diary', 'wishes']) {
        assert.deepEqual(on({ ...ALL_OFF, [key]: true, agent_mode: 'helper' }), inOrder([...always, 'character']));
        assert.deepEqual(on({ ...ALL_OFF, [key]: true, agent_mode: 'companion' }), inOrder([...always, 'character', key]));
    }
    // The camera draws dark places lit, so fair play's limit on sight turns it off.
    assert.deepEqual(on({ ...ALL_OFF, allow_vision: true }), inOrder([...always, 'vision']));
    assert.deepEqual(on({ ...ALL_OFF, allow_vision: true, fair_play: 'strict' }), inOrder([...always, 'fair_play']));
    // Training traces record unless capture is turned off, as settings.js has it; with no training block, nothing.
    assert.deepEqual(on({ ...ALL_OFF, training: { capture: true } }), inOrder([...always, 'training']));
    assert.deepEqual(on({ ...ALL_OFF, training: {} }), inOrder([...always, 'training']));
    assert.deepEqual(on({ ...ALL_OFF, training: { capture: false } }), always);
    for (const rule of ['protect_builds', 'protect_players', 'protect_animals', 'protect_chests', 'close_gates'])
        assert.deepEqual(on({ ...ALL_OFF, good_neighbor: { ...ALL_OFF.good_neighbor, [rule]: true } }), inOrder([...always, 'good_neighbor']));
    // A profile can turn fair play on or off for its own agent.
    const fairPlay = MODULES.find(module => module.name === 'fair_play');
    assert.equal(fairPlay.enabled({ fair_play: 'off' }, { fair_play: 'strict' }), true);
    assert.equal(fairPlay.enabled({ fair_play: 'strict' }, { fair_play: 'off' }), false);
});

test('the list an agent runs is the built-in modules, then its extra modules', async () => {
    assert.deepEqual(await listModules({}), [...MODULES]);
    await assert.rejects(listModules({ extra_modules: ['../settings'] }), /is not a module's name/);
});

test('starting the modules gives the agent a kernel, found from the agent and its bot, that follows the bot', () => {
    const seen = [];
    const bot = Object.assign(new EventEmitter(), { game: { dimension: 'overworld' } });
    startTickPhase(bot, 'early'); // as initBot does: the tick reflexes run on it
    const agent = { name: 'andy', bot, prompter: { profile: { name: 'andy' } } };
    const kernel = startModules(agent, [...MODULES, { name: 'watch', setup: ctx => {
        seen.push(['setup', ctx.profile.name]);
        ctx.at('plugins', () => seen.push('plugins'));
        ctx.at('scope', (life, scope) => seen.push(scope));
    } }], { config: { ...ALL_OFF, world_id: 'home' } });
    assert.equal(kernelOf(agent), kernel);
    assert.equal(kernelOf(bot), kernel);
    assert.deepEqual(kernel.modules.filter(module => module.on).map(module => module.name), ['told_once', 'self_prompting', 'tick_reflexes', 'routing', 'usage_budget', 'teamwork', 'page_controls', 'watch']);
    bot.emit('inject_allowed');
    bot.emit('spawn');
    assert.deepEqual(seen, [['setup', 'andy'], 'plugins', 'world:home/overworld']);
    kernel.dispose();
});

test('a module that fails to set up stops the start', () => {
    const agent = { name: 'andy', bot: new EventEmitter(), prompter: { profile: {} } };
    assert.throws(() => startModules(agent, [{ name: 'broken', setup() { throw new Error('no book'); } }], { config: ALL_OFF }),
        /Module "broken" failed to set up: no book/);
});

test('the agent exits only once its modules have ended, with the first exit code asked for', async t => {
    const events = [];
    const agent = new Agent();
    agent.name = 'Andy';
    createKernel({ agent, log: quiet }).add({ name: 'saver', setup: ctx => ctx.at('end', async () => {
        await new Promise(resolve => setTimeout(resolve, 10));
        events.push('saved');
    }) });
    t.mock.method(process, 'exit', code => { events.push(['exit', code]); });
    const exiting = agent.exit(0);
    agent.exit(1);
    assert.deepEqual(events, []);
    await exiting;
    assert.deepEqual(events, ['saved', ['exit', 0]]);
});

test('a module that fails at a spawn ends the agent through its exit: the history and the other modules are saved first', async t => {
    for (const fails of [() => { throw new Error('no map'); }, async () => { throw new Error('no map'); }]) {
        const events = [];
        const agent = new Agent();
        const bot = Object.assign(new EventEmitter(), { game: { dimension: 'overworld' } });
        Object.assign(agent, {
            name: 'Andy', bot, prompter: { profile: {} }, spawned: true,
            history: { add: async (role, msg) => { events.push(['add', role, msg]); }, save: async () => { events.push('save'); } },
        });
        t.mock.method(console, 'error', () => {});
        t.mock.method(process, 'exit', code => { events.push(['exit', code]); });
        startModules(agent, [
            { name: 'saver', setup: ctx => ctx.at('end', () => { events.push('saved'); }) },
            { name: 'broken', setup: ctx => ctx.at('spawn', fails) },
        ], { config: ALL_OFF });
        bot.emit('spawn'); // thrown here, it would land in mineflayer's event, and end the process unsaved
        await new Promise(resolve => setImmediate(resolve));
        await agent._exiting;
        assert.deepEqual(events.slice(1), ['save', 'saved', ['exit', 1]]);
        assert.match(events[0][2], /A module failed: Module "broken" failed at "spawn": no map/);
        t.mock.restoreAll();
    }
});

test('once the agent is exiting, the action running is stopped and none is resumed', async t => {
    const events = [];
    const agent = new Agent();
    agent.name = 'Andy';
    agent.actions = { cancelResume: () => events.push('no resume'), stop: async () => { events.push('stopped'); } };
    createKernel({ agent, log: quiet }).add({ name: 'saver', setup: ctx => ctx.at('end', () => { events.push('saved'); }) });
    t.mock.method(process, 'exit', code => { events.push(['exit', code]); });
    await agent.exit(0);
    assert.deepEqual(events, ['no resume', 'stopped', 'saved', ['exit', 0]]);
});

test('on Bedrock the agent leaves the server before its process ends, once its modules have ended', async t => {
    // A Bedrock server that isn't told keeps the player in the world for seconds, and a bot started again under the
    // same name is turned away.
    const events = [];
    const agent = new Agent();
    const bot = Object.assign(new EventEmitter(), {
        registry: { version: { type: 'bedrock' } },
        chat: words => { setTimeout(() => events.push(words), 20); }, // it goes out with the next batch
        quit: () => { events.push('left'); bot.emit('end', 'closed'); },
    });
    Object.assign(agent, { name: 'Andy', bot, spawned: true, history: { add: (_role, msg) => { events.push(['add', msg]); }, save: () => {} } });
    bot.once('end', reason => agent.onDisconnect('Disconnected', reason));
    createKernel({ agent, log: quiet }).add({ name: 'saver', setup: ctx => ctx.at('end', () => { events.push('saved'); }) });
    t.mock.method(console, 'error', () => {});
    t.mock.method(process, 'exit', code => { events.push(['exit', code]); });
    await agent.cleanKill('Stopped (SIGINT).', 0);
    assert.deepEqual(events, [['add', 'Stopped (SIGINT).'], 'saved', 'Exiting.', 'left', ['exit', 0]],
        'its last words go out, and the connection it closed itself is not taken for a disconnect');
});

test('an agent with no modules has nothing to wait for at the end', async () => {
    await endModules({ name: 'andy' });
    await endModules(new Agent());
});

test('a module that reaches the exit again from its own end waits for the same exit, and its code does not get in first', async t => {
    const events = [];
    const agent = new Agent();
    agent.name = 'Andy';
    createKernel({ agent, log: quiet }).add({ name: 'hasty', setup: ctx => ctx.at('end', () => { events.push('ended'); agent.exit(1); }) });
    t.mock.method(process, 'exit', code => { events.push(['exit', code]); });
    await agent.exit(0);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['ended', ['exit', 0]]);
});

test('the modules are told why the agent exits: the shutdown message and the exit code', async t => {
    const told = [];
    const watcher = { name: 'watcher', setup: ctx => ctx.at('end', (life, why) => { told.push(why); }) };
    t.mock.method(process, 'exit', () => {});
    t.mock.method(console, 'error', () => {});

    // cleanKill's message is the reason.
    const agent = new Agent();
    Object.assign(agent, { name: 'Andy', spawned: true, history: { add() {}, save() {} } });
    createKernel({ agent, log: quiet }).add(watcher);
    await agent.cleanKill('Stopped (SIGINT).', 0);
    // An exit with no words says none.
    const other = new Agent();
    other.name = 'Steve';
    createKernel({ agent: other, log: quiet }).add(watcher);
    await other.exit(1);
    // A process that ends any other way tells its exit code.
    const third = new Agent();
    third.name = 'Alex';
    createKernel({ agent: third, log: quiet }).add(watcher);
    const proc = new EventEmitter();
    third.endModulesOnExit(proc);
    proc.emit('exit', 7);
    assert.deepEqual(told, [{ reason: 'Stopped (SIGINT).', code: 0 }, { reason: null, code: 1 }, { reason: null, code: 7 }]);
});

test('a process that goes without the agent\'s exit still tells the modules of the end, once', async t => {
    const saver = events => ({ name: 'saver', setup: ctx => ctx.at('end', () => { events.push('saved'); }) });
    // An uncaught error, or a process.exit somewhere else: nothing is waited for, and what is done at once is done.
    const events = [];
    const agent = new Agent();
    agent.name = 'Andy';
    createKernel({ agent, log: quiet }).add(saver(events));
    const proc = new EventEmitter();
    agent.endModulesOnExit(proc);
    proc.emit('exit', 1);
    assert.deepEqual(events, ['saved'], 'by the time the event has been handled');

    // After the agent's own exit the end has come already.
    const later = [];
    const other = new Agent();
    other.name = 'Steve';
    createKernel({ agent: other, log: quiet }).add(saver(later));
    t.mock.method(process, 'exit', code => { later.push(['exit', code]); });
    other.endModulesOnExit(proc);
    await other.exit(0);
    proc.emit('exit', 0);
    assert.deepEqual(later, ['saved', ['exit', 0]]);
    // An agent that never got its modules has nothing to end.
    const bare = new Agent();
    bare.endModulesOnExit(proc);
    proc.emit('exit', 1);
});

test('a real process that dies of an uncaught error has told its modules of the end', async () => {
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const src = file => JSON.stringify(new URL(`../../src/agent/${file}`, import.meta.url).href);
    const file = path.join(tempDir('uncaught-'), 'saved.txt');
    const code = `
        import { writeFileSync } from 'node:fs';
        import { Agent } from ${src('agent.js')};
        import { createKernel } from ${src('framework/index.js')};
        const agent = new Agent();
        agent.name = 'Andy';
        createKernel({ agent }).add({ name: 'saver', setup: ctx => ctx.at('end', () => writeFileSync(${JSON.stringify(file)}, 'saved')) });
        agent.endModulesOnExit();
        setTimeout(() => { throw new Error('the roof fell in'); }, 0);`;
    const { error, stderr } = await new Promise(resolve => {
        execFile(process.execPath, ['--input-type=module', '-e', code], { cwd: root, timeout: 60000, killSignal: 'SIGKILL' },
            (error, stdout, stderr) => resolve({ error, stderr }));
    });
    assert.equal(error?.code, 1, `the process ends as an uncaught error ends it\n${stderr}`);
    assert.match(stderr, /the roof fell in/);
    assert.equal(readFileSync(file, 'utf8'), 'saved');
});
