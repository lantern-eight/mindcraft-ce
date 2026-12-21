// SPDX-License-Identifier: CC0-1.0
// A player's message passes the agent's intake (agent.receiveMessage) once: the modules are offered it there
// (MESSAGE), before it goes into history or waits on the listen cooldown, and the answer it gets is the agent's
// turn for that player (TURN), however long the cooldown held it (src/agent/turn/points.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { Agent } from '../../src/agent/agent.js';
import { MESSAGE } from '../../src/agent/turn/points.js';
import { askerOf } from '../../src/agent/turn/asker.js';
import { takeWaypoints } from '../../src/agent/memory/waypoints.js';
import { createGrants, takeGrants } from '../../src/agent/neighbor/grants.js';
import { attach } from '../helpers/attach.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// A whole agent on a bot with no world, whose model answers every prompt "okay".
async function chattyAgent(t, overrides = {}) {
    t.mock.method(console, 'log', () => {});
    t.after(() => setSettings({}));
    setSettings({ ...rootSettings, language: 'en', max_commands: 3, only_chat_with: [], listen_cooldown: 20, ...overrides });
    const agent = new Agent();
    agent.name = 'TestBot';
    agent.shut_up = false;
    agent.actions = { currentActionLabel: '', executing: false, stop: async () => {}, cancelResume() {} };
    const history = [];
    agent.history = {
        add: (source, message) => { history.push([source, message]); },
        save: async () => {},
        getHistory: () => history.map(([source, message]) => ({ role: 'user', content: `${source}: ${message}` })),
    };
    const prompts = [], askers = [];
    agent.prompter = {
        promptConvo: messages => {
            prompts.push(messages.map(m => m.content));
            askers.push(askerOf(agent).behind());
            return Promise.resolve('okay');
        },
    };
    const said = [];
    agent.routeResponse = (to, message) => { said.push([to, message]); };
    agent.openChat = message => { said.push(['chat', message]); };
    const bot = Object.assign(new EventEmitter(), {
        modes: { behavior_log: '', flushBehaviorLog: () => '' },
        autoEat: { setOpts() {}, enableAuto() {}, eat: () => Promise.resolve(true) },
        food: 20, entity: { position: new Vec3(0, 64, 0) }, entities: {}, interrupt_code: false, output: '',
    });
    agent.bot = bot;
    await agent._setupEventHandlers(null, null, 'note');
    return { agent, bot, history, prompts, askers, said };
}

test('a whispered waypoint is saved, and never goes into history or to the model', async t => {
    const { agent, bot, history, prompts } = await chattyAgent(t);
    const saved = [];
    attach(agent, ctx => takeWaypoints(ctx, (player, waypoint) => { saved.push([player, waypoint.name]); return true; }));
    bot.emit('whisper', 'Steve', '[name:Base, x:10, y:64, z:20, dim:minecraft:overworld]');
    await wait(50);
    assert.deepEqual(saved, [['Steve', 'Base']]);
    assert.deepEqual(history, []);
    assert.deepEqual(prompts, []);
});

test('a grant typed without the ! is taken like one with it, and the model never hears of it', async t => {
    const { agent, bot, history, prompts, said } = await chattyAgent(t);
    const grants = createGrants();
    attach(agent, ctx => takeGrants(ctx, { grants, say: text => said.push(['grants', text]) }));
    bot.emit('whisper', 'Steve', 'allowBreak 3 70 -2');
    bot.emit('chat', 'Alex', '!allowBreak 4 70 -2');
    await wait(50);
    assert.deepEqual(grants.grantsAt(3, 70, -2), [{ by: 'Steve', ownOnly: false }]);
    assert.deepEqual(grants.grantsAt(4, 70, -2), [{ by: 'Alex', ownOnly: false }]);
    assert.equal(said.filter(([to]) => to === 'grants').length, 2);
    assert.deepEqual(history, []);
    assert.deepEqual(prompts, []);
});

test('the answer that waited on the cooldown is the turn of the player it answers', async t => {
    const { agent, bot, prompts, askers } = await chattyAgent(t);
    askerOf(agent);
    bot.emit('whisper', 'Steve', 'can you build me a wall?');
    await wait(5);
    assert.deepEqual(askerOf(agent).behind(), { asked: null, by: null }, 'nobody is answered while the cooldown waits');
    await wait(50);
    assert.equal(prompts.length, 1);
    assert.deepEqual(askers, [{ asked: true, by: 'Steve' }]);
});

test('each message is offered to the modules once, whichever way it comes in', async t => {
    const { agent, bot, prompts, said } = await chattyAgent(t);
    const offered = [];
    attach(agent, ctx => ctx.observe(MESSAGE, ({ args, result }) => offered.push([...args, result])));
    bot.emit('whisper', 'Steve', 'go dig a tunnel');
    bot.emit('whisper', 'Steve', '!stop');
    await agent.handleMessage('system', 'keep going', 1);
    await wait(50);
    assert.deepEqual(offered.filter(([source]) => source === 'Steve'), [['Steve', 'go dig a tunnel', false], ['Steve', '!stop', false]],
        'a player\'s chat and command, once each, in the order said');
    assert.deepEqual(offered.filter(([source]) => source !== 'Steve'), [['system', 'keep going', false]]);
    assert.ok(said.some(([to, message]) => to === 'Steve' && message === 'Agent stopped.'), 'the command ran');
    assert.equal(prompts.length, 1, 'the stop cancelled the chat waiting before it; the system was answered');
});

test('a command a player runs is that player\'s turn', async t => {
    const { agent } = await chattyAgent(t);
    askerOf(agent);
    let during = null;
    const result = await agent.runUserCommand('Steve', '!stats', () => { during = askerOf(agent).behind(); return 'all well'; });
    assert.equal(result, 'all well');
    assert.deepEqual(during, { asked: true, by: 'Steve' });
    assert.deepEqual(askerOf(agent).behind(), { asked: null, by: null });
});
