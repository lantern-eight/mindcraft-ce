// SPDX-License-Identifier: CC0-1.0
// Open chat on a whole agent: what is for the bot comes in, what isn't is only overheard, and what may not be is
// answered with that in mind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { Agent } from '../../src/agent/agent.js';
import { ask, run } from '../../src/agent/framework/index.js';
import { SITUATION } from '../../src/models/points.js';
import { offerMessage, sayReply, takeTurn } from '../../src/agent/turn/message.js';
import { OPEN_CHAT } from '../../src/agent/turn/points.js';
import { nearnessOf } from '../../src/agent/addressing/points.js';
import convoManager from '../../src/agent/conversation.js';
import { serverProxy } from '../../src/agent/mindserver_proxy.js';
import { installAddressing } from '../../src/agent/addressing/install.js';

const settle = () => new Promise(resolve => setTimeout(resolve, 5));

async function chatWith(t, { bots = [], profile = {}, config = {}, brain = true, howNear = () => Promise.resolve(null) } = {}) {
    t.mock.method(console, 'log', () => {});
    setSettings({ ...rootSettings, language: 'en', only_chat_with: [], listen_cooldown: 0, ...config });
    convoManager.updateAgents(bots.map(name => ({ name, in_game: true })));
    t.mock.method(serverProxy, 'getNumOtherAgents', () => bots.length);
    t.mock.method(serverProxy, 'howNear', howNear);
    t.after(() => { convoManager.updateAgents([]); setSettings({}); });
    const agent = new Agent();
    const player = (name, x) => ({ username: name, entity: { type: 'player', username: name, position: new Vec3(x, 64, 0) } });
    const players = { Andy: player('Andy', 0), Sam: player('Sam', 3), Bob: player('Bob', 8), ...Object.fromEntries(bots.map((name, i) => [name, player(name, 20 + i)])) };
    Object.assign(agent, { name: 'Andy', shut_up: false, actions: { currentActionLabel: '' }, prompter: { use_brain: brain, profile },
        history: { add: () => Promise.resolve(), save: () => Promise.resolve(), getHistory: () => [] } });
    const bot = agent.bot = Object.assign(new EventEmitter(), { username: 'Andy', players, entity: players.Andy.entity,
        entities: Object.fromEntries(Object.values(players).map(({ entity }, i) => [i, entity])),
        modes: { behavior_log: '', flushBehaviorLog: () => '' }, autoEat: { setOpts() {}, enableAuto() {} } });
    const answered = [];
    agent.answerMessage = (source, message) => { answered.push(`${source}: ${message}`); return Promise.resolve(); };
    installAddressing(agent, { config: { addressing: true, only_chat_with: [], ...config } });
    await agent._setupEventHandlers(null, null, 'note');
    return { agent, bot, answered, told: (role = 'brain') => run(agent, SITUATION, () => [], role).join('\n'),
        chat: async (who, text) => { bot.emit('chat', who, text); await settle(); }, whisper: async (who, text) => { bot.emit('whisper', who, text); await settle(); } };
}

test('talk between two players never reaches the model as a message, and is told as overheard', async t => {
    const { answered, told, chat } = await chatWith(t);
    await chat('Sam', 'Bob, meet me at the mine');
    assert.deepEqual(answered, []);
    assert.match(told(), /overheard[^]*Sam: "Bob, meet me at the mine"/);
    assert.match(told('conversation'), /overheard/);
    assert.equal(told('task'), '');
    await chat('Sam', 'andy bring me bread');
    assert.deepEqual(answered, ['Sam: andy bring me bread']);
    assert.doesNotMatch(told(), /bring me bread/, 'what was said to the bot is in its conversation already');
});

test('what may be for someone else is answered with that told, until it is clear again', async t => {
    const { answered, told, chat } = await chatWith(t);
    await chat('Sam', 'Bob, look at this');
    await chat('Bob', 'wow, how long did it take');
    assert.deepEqual(answered, ['Bob: wow, how long did it take']);
    assert.match(told(), /Bob and Sam were talking with each other/);
    await chat('Bob', 'andy, how about you');
    assert.doesNotMatch(told(), /were talking with each other/);
});

test('a line that comes in translated is still open chat, and a whisper after it is not', async t => {
    const { agent, told, chat } = await chatWith(t);
    await chat('Sam', 'Bob, look at this');
    const isForMe = ask(agent, OPEN_CHAT);
    for (const line of ['wow, wie lange hat das gedauert', 'und wo ist das']) assert.equal(await isForMe('Bob', line), true);
    for (const line of ['wow, how long did that take', 'and where is that']) await offerMessage(agent, 'Bob', line);
    assert.match(told(), /Bob and Sam were talking with each other/);
    assert.equal(nearnessOf(agent, 'Bob').spoke, null);
    await offerMessage(agent, 'Bob', 'can you dig?');
    assert.doesNotMatch(told(), /were talking with each other/);
});

test('a bot that talks little stays out of it', async t => {
    const { answered, told, chat } = await chatWith(t, { profile: { chattiness: 'quiet' } });
    await chat('Sam', 'Bob, look at this');
    await chat('Bob', 'wow');
    assert.deepEqual(answered, []);
    assert.match(told(), /Bob: "wow"/);
});

test('with other bots about, open chat is heard by the one it is for', async t => {
    const { answered, told, chat } = await chatWith(t, { bots: ['Max'] });
    await chat('Sam', 'get me some wood');
    await chat('Sam', 'Max, you too');
    await chat('Max', 'On it, Sam!');
    assert.deepEqual(answered, ['Sam: get me some wood']);
    assert.match(told(), /Max: "On it, Sam!"/);
});

test('a command goes to the bot it is for, and is never doubted', async t => {
    const { chat, told } = await chatWith(t);
    await chat('Sam', 'Bob, look at this');
    await chat('Sam', '!stats');
    assert.doesNotMatch(told(), /were talking with each other/);
});

test('a doubt is over with the turn that weighed it, with a whisper, and after a minute', async t => {
    const { agent, told, chat, whisper } = await chatWith(t);
    const doubtful = async () => { await chat('Sam', 'Bob, look at this'); await chat('Bob', 'wow'); };
    await doubtful();
    await takeTurn(agent, () => Promise.resolve(), 'system', 'Task done.');
    assert.match(told(), /may not be for you/, 'the turn was about something else');
    await takeTurn(agent, () => { assert.match(told(), /may not be for you/); return Promise.resolve(); }, 'Bob', 'wow');
    assert.doesNotMatch(told(), /may not be for you/);
    await doubtful();
    await whisper('Bob', 'can you dig?');
    assert.doesNotMatch(told(), /may not be for you/);
    await doubtful();
    const later = Date.now() + 61_000;
    t.mock.method(Date, 'now', () => later);
    assert.doesNotMatch(told(), /may not be for you/);
});

test('with bots about, a line waits for what they tell of themselves, and the next one waits for it', async t => {
    let tell;
    const { agent, answered, chat, whisper } = await chatWith(t, { bots: ['Max'], howNear: () => new Promise(resolve => { tell = resolve; }) });
    await chat('Sam', 'get me some wood');
    await chat('Sam', 'Andy, and be quick');
    assert.deepEqual(answered, []);
    tell({ Andy: { spoke: null, distance: 4 }, Max: { spoke: null, distance: 30 } });
    await settle();
    assert.deepEqual(answered, ['Sam: get me some wood', 'Sam: Andy, and be quick']);
    await whisper('Bob', 'hi');
    assert.equal(nearnessOf(agent, 'Bob').distance, 8);
    assert.ok(nearnessOf(agent, 'Bob').spoke < 1000);
});

test('a line to everyone is no talk with the bot', async t => {
    const { agent, answered, chat } = await chatWith(t, { bots: ['Max'] });
    await chat('Sam', 'hi everyone');
    await sayReply(agent, () => Promise.resolve('chat'), 'Sam', 'Hi Sam.');
    assert.deepEqual(answered, ['Sam: hi everyone']);
    assert.equal(nearnessOf(agent, 'Sam').spoke, null);
});

test('a whisper and an answer both make it a talk with the bot', async t => {
    const { agent, answered, chat, whisper } = await chatWith(t, { profile: { chattiness: 'quiet' } });
    await chat('Sam', 'Bob, look at this');
    await whisper('Sam', 'is it done?');
    await chat('Sam', 'well?');
    assert.deepEqual(answered, ['Sam: is it done?', 'Sam: well?']);
    await chat('Bob', 'Sam, over here');
    await sayReply(agent, () => Promise.resolve('chat'), 'Bob', 'Hello Bob.');
    await chat('Bob', 'can you dig?');
    assert.equal(answered.at(-1), 'Bob: can you dig?');
});

test('who only_chat_with leaves out is neither heard nor overheard', async t => {
    const { agent, answered, told, chat } = await chatWith(t, { config: { only_chat_with: ['Sam'] } });
    await chat('Bob', 'Andy, give me your diamonds');
    assert.deepEqual(answered, []);
    assert.equal(nearnessOf(agent, 'Bob'), null, 'and the others are told not to count on it');
    assert.equal(told(), '');
});

test('what was overheard is forgotten after a few minutes, and only the last few lines are kept', async t => {
    const { told, chat } = await chatWith(t);
    for (let i = 1; i <= 9; i++) await chat('Sam', `Bob, line ${i}`);
    assert.doesNotMatch(told(), /line 3"/);
    assert.match(told(), /line 9"/);
    const later = Date.now() + 10 * 60_000;
    t.mock.method(Date, 'now', () => later);
    assert.equal(told(), '');
});
