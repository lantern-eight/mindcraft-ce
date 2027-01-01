// SPDX-License-Identifier: CC0-1.0
// A mode that keeps the bot alive, switched off by the model, comes back on: when its job is done, when the bot dies, or
// after five minutes. What a player switches stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { getCommand } from '../../src/agent/commands/index.js';
import { carryOut } from '../../src/agent/commands/tool_call.js';
import { kernelOf } from '../../src/agent/framework/index.js';
import { serverProxy } from '../../src/agent/mindserver_proxy.js';
import { initModes, registerMode } from '../../src/agent/modes.js';
import { LONGEST_MS, SAFETY, installSafetyBack } from '../../src/agent/safety_back/index.js';
import { SELF_PROMPTER, NO_SELF_PROMPTING } from '../../src/agent/self_prompting/points.js';
import { takeTurn } from '../../src/agent/turn/message.js';
import { asRead } from '../helpers/news.js';
import { Facts } from '../../src/utils/facts.js';
import { attach } from '../helpers/attach.js';

const setMode = getCommand('!setMode');
const moment = () => new Promise(resolve => { setImmediate(resolve); });

function makeAgent(t, { brain = true, on = true } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(console, 'log', () => {});
    const agent = {
        name: 'Bot', task: null, isIdle: () => true, actions: { currentActionLabel: '' }, prompter: { getInitModes: () => ({}) },
        bot: Object.assign(new EventEmitter(), { entity: { position: { x: 0, y: 64, z: 0 } } }),
    };
    if (brain) agent.agentSystem = { currentDirective: { id: 'dig' }, events: new Facts() };
    initModes(agent);
    for (const name of ['mob_safety', 'creeper_safety', 'nights'])
        registerMode(agent.bot.modes, { name, description: name, interrupts: [], on: true, update() {} }, { after: 'self_preservation' });
    const kept = {};  // how the MindServer has the modes, which a restarted bot starts from
    t.mock.method(serverProxy, 'reportModes', modes => { for (const mode of modes) kept[mode.name] = mode.on; });
    const installed = installSafetyBack(agent, { config: { safety_back: on } });
    assert.equal(installed, on || null);
    const isOn = name => agent.bot.modes.isOn(name);
    /** The model calls !setMode. */
    const switches = (name, to, by = 'task') => carryOut(agent, { id: '1', name: 'setMode', arguments: { mode_name: name, on: to } },
        { by, stopped: () => false, perform: call => setMode.perform(agent, call.arguments.mode_name, call.arguments.on) });
    const nextJob = current => {
        const previous = agent.agentSystem.currentDirective;
        agent.agentSystem.currentDirective = current;
        agent.agentSystem.events.tell('directive', { previous, current, last: previous });
    };
    return { agent, isOn, kept, switches, nextJob };
}

test('what the model switched off for a job is on again when the job is done', async t => {
    const { isOn, switches, nextJob } = makeAgent(t);
    assert.match(await switches('mob_safety', false), /^Mode mob_safety is now off\. It comes back on by itself when this job is done, if you die, or after 5 minutes\./);
    await switches('creeper_safety', false);
    assert.deepEqual([isOn('mob_safety'), isOn('creeper_safety')], [false, false]);
    nextJob(null);
    assert.deepEqual([isOn('mob_safety'), isOn('creeper_safety')], [true, true]);
});

test('a job that takes the place of another ends it', async t => {
    const { isOn, switches, nextJob } = makeAgent(t);
    await switches('mob_safety', false);
    nextJob({ id: 'build' });
    assert.equal(isOn('mob_safety'), true);
});

test('a longer job has it back after five minutes, and the model is told once', async t => {
    const { agent, isOn, switches } = makeAgent(t);
    await switches('mob_safety', false);
    t.mock.timers.tick(LONGEST_MS - 1000);
    // Switching off what is off already doesn't make it longer.
    assert.equal(await switches('mob_safety', false), 'Mode mob_safety is already off.');
    assert.equal(isOn('mob_safety'), false);
    assert.equal(asRead(agent, 'Dug.'), 'Dug.');
    t.mock.timers.tick(1000);
    assert.equal(isOn('mob_safety'), true);
    assert.match(asRead(agent, 'Dug.'), /\[On again after 5 minutes: mob_safety\]/);
    assert.equal(asRead(agent, 'Dug.'), 'Dug.');
    // It may be switched off again, for as long.
    assert.match(await switches('mob_safety', false), /now off/);
    t.mock.timers.tick(LONGEST_MS);
    assert.equal(isOn('mob_safety'), true);
});

test('a mode that is off again by the time it is read of is not said to be on', async t => {
    const { agent, switches } = makeAgent(t);
    await switches('mob_safety', false);
    await switches('creeper_safety', false);
    t.mock.timers.tick(LONGEST_MS);
    assert.match(asRead(agent, 'Dug.', 'task'), /\[On again after 5 minutes: mob_safety, creeper_safety\]$/);
    await switches('mob_safety', false);
    assert.equal(asRead(agent, 'Dug.', 'brain'), 'Dug.\n[On again after 5 minutes: creeper_safety]');
});

test('it is on again when the bot dies', async t => {
    const { agent, isOn, switches } = makeAgent(t);
    await switches('nights', false);
    agent.bot.emit('death');
    assert.equal(isOn('nights'), true);
});

test('what a player switches stays, also when the model had switched it before', async t => {
    const { agent, isOn, switches, nextJob } = makeAgent(t);
    await setMode.perform(agent, 'creeper_safety', false);
    await switches('mob_safety', false);
    agent.bot.modes.setOn('mob_safety', false); // the switch on the MindServer page
    nextJob(null);
    t.mock.timers.tick(LONGEST_MS);
    assert.deepEqual([isOn('creeper_safety'), isOn('mob_safety')], [false, false]);
});

test('the model\'s own switch back on settles it, and a mode of another kind is its own to switch', async t => {
    const { isOn, switches, nextJob } = makeAgent(t);
    await switches('mob_safety', false);
    assert.equal(await switches('mob_safety', true), 'Mode mob_safety is now on.');
    assert.equal(await switches('item_collecting', false), 'Mode item_collecting is now off.');
    nextJob(null);
    assert.deepEqual([isOn('mob_safety'), isOn('item_collecting')], [true, false]);
});

test('a restarted bot starts with it on, whatever else was switched meanwhile', async t => {
    const { agent, isOn, kept, switches, nextJob } = makeAgent(t);
    await switches('mob_safety', false);
    assert.equal(kept.mob_safety, true);
    await setMode.perform(agent, 'creeper_safety', false);
    await moment();
    assert.deepEqual([kept.mob_safety, kept.creeper_safety, isOn('mob_safety')], [true, false, false]);
    nextJob(null);
    assert.deepEqual([kept.mob_safety, kept.creeper_safety], [true, false]);
});

test('with no Brain it lasts as long as the answer to the message', async t => {
    const { agent, isOn, switches } = makeAgent(t, { brain: false });
    await takeTurn(agent, async () => {
        await switches('mob_safety', false, 'conversation');
        assert.equal(isOn('mob_safety'), false);
        // Someone else is answered meanwhile.
        await takeTurn(agent, async () => {}, 'Sam', 'hi');
        assert.equal(isOn('mob_safety'), false);
    }, 'Alex', 'dig a hole');
    assert.equal(isOn('mob_safety'), true);
});

test('a goal the bot prompts itself with is one job, though it is many turns', async t => {
    const { agent, isOn, switches } = makeAgent(t, { brain: false });
    const goal = { ...NO_SELF_PROMPTING, isActive: () => goal.active, active: true };
    attach(agent, ctx => { ctx.provide(SELF_PROMPTER, goal); });
    await takeTurn(agent, () => switches('mob_safety', false, 'conversation'), 'system', 'go on');
    assert.equal(isOn('mob_safety'), false);
    goal.active = false;
    await takeTurn(agent, async () => {}, 'system', 'done');
    assert.equal(isOn('mob_safety'), true);
});

test('the setting switched off gives back what was still off, after the modes are put as they were', async t => {
    const { agent, isOn, switches } = makeAgent(t);
    await switches('mob_safety', false);
    const switchesBefore = agent.bot.modes.getJson();
    kernelOf(agent).dispose();
    agent.bot.modes.loadJson(switchesBefore); // as live_settings.js does
    await moment();
    assert.equal(isOn('mob_safety'), true);
});

test('left off, a mode stays as the model set it', async t => {
    const { isOn, switches, nextJob } = makeAgent(t, { on: false });
    assert.equal(await switches('mob_safety', false), 'Mode mob_safety is now off.');
    nextJob(null);
    assert.equal(isOn('mob_safety'), false);
});

test('every mode it covers is one a bot has', async () => {
    const { readFileSync, globSync } = await import('node:fs');
    const source = globSync('src/agent/{modes.js,reflexes/*.js,nights/*.js}').map(file => readFileSync(file, 'utf8')).join('\n');
    for (const name of SAFETY) assert.match(source, new RegExp(`name: '${name}'|= '${name}'`), name);
});
