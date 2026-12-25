// SPDX-License-Identifier: CC0-1.0
// Nights on an agent: its commands and its mode, what it does when, and that a shelter never holds the bot in.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { withModes } from '../helpers/modes.js';
import { loadGameData } from '../helpers/game_data.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { kernelOf, run } from '../../src/agent/framework/index.js';
import { SITUATION } from '../../src/models/points.js';

await loadGameData();
const { installNights } = await import('../../src/agent/nights/install.js');

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) kernelOf(agent)?.remove('nights'); });

function agentIn({ brain = false, goals = 1, held = false, build = () => {} } = {}) {
    const world = fixtureWorld();
    world.fill('grass_block', [-8, -1, -8], [8, -1, 8]);
    build(world);
    const bot = walkerBot(world, { position: [0.5, 0, 0.5] });
    Object.assign(bot, { health: 20, food: 20, username: 'Bob', time: { timeOfDay: 12100 }, game: { ...bot.game, gameMode: 'survival', difficulty: 'normal', dimension: 'overworld' }, output: '' });
    bot.pathfinder.goto = () => { bot.emit('walk'); return Promise.resolve(); };
    const woken = [];
    const agent = {
        name: 'Bob', bot, blocked_actions: [], shut_up: true, last_sender: null, prompter: { use_brain: brain, profile: {} },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt() { bot.interrupt_code = true; },
        handleMessage: async () => {}, memory_bank: { recallPlace: () => undefined },
        ...(brain ? { agentSystem: { events: new EventEmitter(), wake: (...args) => woken.push(args), held, brain: { goals: { active: () => new Array(goals).fill({}) } } } } : {}),
    };
    agent.actions = new ActionManager(agent);
    agent.isIdle = () => !agent.actions.executing;
    withModes(agent);
    agents.push(agent);
    const nights = installNights(agent, { config: { nights: true } });
    return { agent, bot, world, nights, woken };
}

test('off by its setting', () => {
    const { agent } = agentIn();
    kernelOf(agent).remove('nights');
    assert.equal(installNights(agent, { config: {} }), null);
});

test('it adds !shelter, and !goToBed in place of the one there was', () => {
    const { agent } = agentIn();
    assert.match(getCommand('!shelter', agent).description, /Shut yourself in/);
    assert.match(getCommand('!goToBed', agent).description, /puts down the bed you carry/);
    assert.equal(agent.bot.modes.exists('nights'), true);
});

test('at nightfall in the open the Brain is told once, with the facts', () => {
    const { nights, woken } = agentIn({ brain: true });
    nights.mode.update();
    assert.equal(woken.length, 1);
    assert.equal(woken[0][0], 'system');
    assert.match(woken[0][1], /Night is falling.*Bed: none that you know of/s);
    assert.deepEqual(woken[0][2], { kind: 'dusk' });
    assert.equal(nights.view().open, true);
});

test('with no job and no goal, or stopped by a player, no model is asked', () => {
    for (const options of [{ goals: 0 }, { held: true }]) {
        const { nights, woken } = agentIn({ brain: true, ...options });
        nights.mode.update();
        assert.equal(woken.length, 0);
    }
});

test('by day, and by night in the ground, nothing is said', () => {
    const { bot, nights, woken } = agentIn({ brain: true });
    bot.time.timeOfDay = 6000;
    nights.mode.update();
    const under = agentIn({ brain: true, build: world => world.fill('stone', [-2, 4, -2], [2, 4, 2]) });
    under.nights.mode.update();
    assert.equal(woken.length + under.woken.length, 0);
});

test('a job is left alone whoever gave it, a player or the MindServer page\'s user, and the bot\'s own idea is not', () => {
    const { agent, nights } = agentIn();
    agent.isIdle = () => false;
    const at = source => { agent.taskAgent = { is_running: true, source }; return nights.view().forPlayer; };
    assert.equal(at('Steve'), true);
    assert.equal(at('ADMIN'), true, 'who is no player in the game, and asked all the same');
    assert.equal(at('system'), false);
    agent.isIdle = () => true;
    assert.equal(at('Steve'), false, 'with nothing under way there is nothing to leave alone');
});

test('!shelter by day is turned down', async () => {
    const { agent, bot } = agentIn();
    bot.time.timeOfDay = 6000;
    assert.match(await getCommand('!shelter', agent).perform(agent), /It is day/);
});

test('a walk opens a shelter first, and only the bot\'s own', async () => {
    const walled = world => {
        for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) world.fill('stone', [x, 0, z], [x, 1, z]);
        world.set('dirt', 0, 2, 0);
    };
    const { bot, nights } = agentIn({ build: walled });
    const order = [];
    nights.shelter.open = () => { order.push('open'); return Promise.resolve(); };
    bot.on('walk', () => order.push('walk'));
    await bot.pathfinder.goto({});
    assert.deepEqual(order, ['walk'], 'a hole it did not close is not its to open');
    Object.defineProperty(nights.shelter, 'holds', { get: () => true });
    await bot.pathfinder.goto({});
    assert.deepEqual(order, ['walk', 'open', 'walk']);
});

test('left shut in by a fight that ended its wait, it gets out in the morning', async () => {
    const { bot, nights } = agentIn();
    let left = 0;
    nights.shelter.leave = () => { left++; return Promise.resolve(); };
    Object.defineProperty(nights.shelter, 'holds', { get: () => true });
    bot.time.timeOfDay = 1000;
    nights.mode.update();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(left, 1);
});

test('a request to a model says so while the bot is making itself safe, and nothing otherwise', () => {
    const { agent, bot, nights } = agentIn();
    const lines = () => run(agent, SITUATION, () => ['before'], 'brain');
    assert.deepEqual(lines(), ['before']);
    bot.time.timeOfDay = 18000;
    assert.deepEqual(lines(), ['before']);
    nights.mode.active = true;
    assert.match(lines()[1], /making yourself safe for the night\. It is morning in about 5 min/);
    bot.time.timeOfDay = 6000;
    assert.deepEqual(lines(), ['before']);
});
