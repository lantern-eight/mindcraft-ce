// SPDX-License-Identifier: CC0-1.0
// A player's chat reaches the trace as it reaches the agent: through the agent's own intake (receiveMessage), where
// it is offered to the modules once (MESSAGE). A plain line, with no command in it and no module taking it, is a
// `chat_in` all the same, and so is one a module takes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { Agent } from '../../src/agent/agent.js';
import { MESSAGE } from '../../src/agent/turn/points.js';
import { kernelOf } from '../../src/agent/framework/index.js';
import { installTrainingTraces, listRuns, readRun } from '../../src/agent/training/index.js';
import { attach } from '../helpers/attach.js';
import { tempDir } from '../helpers/temp_dir.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// A whole agent on a bot with no world, whose model answers every prompt "okay", recording into a temp folder.
async function recordedAgent(t) {
    t.mock.method(console, 'log', () => {});
    t.after(() => setSettings({}));
    setSettings({ ...rootSettings, language: 'en', max_commands: 3, only_chat_with: [], listen_cooldown: 20 });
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
    agent.prompter = { promptConvo: () => Promise.resolve('okay') };
    agent.routeResponse = () => {};
    agent.openChat = () => {};
    const bot = Object.assign(new EventEmitter(), {
        modes: { behavior_log: '', flushBehaviorLog: () => '' },
        autoEat: { setOpts() {}, enableAuto() {}, eat: () => Promise.resolve(true) },
        food: 20, entity: { position: new Vec3(0, 64, 0) }, entities: {}, interrupt_code: false, output: '',
        players: {},
    });
    agent.bot = bot;
    await agent._setupEventHandlers(null, null, 'note');
    const root = path.join(tempDir('training-intake-'), 'traces');
    assert.ok(installTrainingTraces(agent, { config: { training: { capture: true } }, root }));
    const run = () => {
        kernelOf(agent).end({ deadlineMs: 0, reason: 'test over' });
        return readRun(listRuns(root)[0]);
    };
    return { agent, bot, history, run };
}

test('a plain line a player says, whispered or in open chat, is recorded as chat_in', async t => {
    const { bot, history, run } = await recordedAgent(t);
    bot.emit('whisper', 'Steve', 'hello');
    bot.emit('chat', 'Alex', 'nice weather today');
    await wait(100);
    assert.deepEqual(history.map(([source]) => source).filter(source => source !== 'TestBot'), ['Steve', 'Alex'], 'the agent heard both');
    const { events, manifest } = run();
    assert.deepEqual(events.filter(e => e.type === 'chat_in').map(e => [e.from, e.text, e.kind, e.taken ?? false]),
        [['Steve', 'hello', 'player', false], ['Alex', 'nice weather today', 'player', false]]);
    assert.deepEqual(manifest.players, ['Steve', 'Alex']);
});

test('a line a module takes is recorded once, and says it was taken', async t => {
    const { agent, bot, history, run } = await recordedAgent(t);
    attach(agent, ctx => ctx.intercept(MESSAGE, 'answer', (next, source, message) => message.startsWith('[name:') ? true : next(source, message)));
    bot.emit('whisper', 'Steve', '[name:Base, x:10, y:64, z:20]');
    await wait(50);
    assert.deepEqual(history, []);
    const chat = run().events.filter(e => e.type === 'chat_in');
    assert.deepEqual(chat.map(e => [e.from, e.text, e.taken]), [['Steve', '[name:Base, x:10, y:64, z:20]', true]]);
});
