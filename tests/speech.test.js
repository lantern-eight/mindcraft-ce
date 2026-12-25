// SPDX-License-Identifier: CC0-1.0
// The bot's voice (src/agent/speak.js, with the `speak` setting on): whatever it says in chat it says aloud, soon,
// and it stops when someone speaks to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import { setSettings } from '../src/agent/settings.js';
import { Agent } from '../src/agent/agent.js';
import { Speaker, sentencesOf } from '../src/agent/speak.js';
import { serverProxy } from '../src/agent/mindserver_proxy.js';

/** Stands in for the programs that speak: each one started is kept, with what it was to say, and ends at once. */
function listen(t) {
    const spoken = [];
    t.mock.method(childProcess, 'spawn', (_program, args, options) => {
        const player = Object.assign(new EventEmitter(), { kill() {} });
        spoken.push(options.env.MINDCRAFT_TTS_TEXT ?? args.at(-1));
        setImmediate(() => player.emit('exit', 0));
        return player;
    });
    syncBuiltinESMExports();
    t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); setSettings({}); });
    return spoken;
}

function speakingAgent(t, settings) {
    setSettings({ only_chat_with: [], chat_ingame: true, speak: true, language: 'en', ...settings });
    t.mock.method(serverProxy, 'getSocket', () => ({ emit() {} }));
    const agent = new Agent();
    agent.name = 'Voice';
    agent.prompter = { profile: { speak_model: 'system' } };
    agent.bot = { supportFeature: () => false, chat() {}, whisper() {} };
    return agent;
}

for (const only_chat_with of [[], ['Ann']]) {
    test(`what the bot says is spoken aloud${only_chat_with.length ? ' when it talks to named players alone' : ''}`, async t => {
        const spoken = listen(t);
        await speakingAgent(t, { only_chat_with }).openChat('Hello there');
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.deepEqual(spoken, ['Hello there']);
    });
}

/** A speaker whose sentences are made and said when the test says so. */
function byHand() {
    const speech = { time: 0, made: [], said: [], killed: 0 };
    const waits = new Map();
    const wait = key => new Promise((resolve, reject) => waits.set(key, { resolve, reject }));
    const settle = () => new Promise(resolve => setImmediate(resolve));
    speech.speaker = new Speaker({
        now: () => speech.time,
        prepare: text => { speech.made.push(text); return wait(`make ${text}`); },
        play: async text => {
            speech.said.push(text);
            const ended = wait(`say ${text}`);
            return { ended, kill: () => { speech.killed++; waits.get(`say ${text}`).resolve(); } };
        },
    });
    speech.finish = async (what, error) => { await settle(); const { resolve, reject } = waits.get(what); error ? reject(error) : resolve('sound'); await settle(); };
    speech.settle = settle;
    return speech;
}

test('a text is said in sentences, a short one with the next', () => {
    assert.deepEqual(sentencesOf('Okay! I will look for iron near 3.5, 64. Then I come back'), ['Okay! I will look for iron near 3.5, 64.', 'Then I come back']);
    assert.deepEqual(sentencesOf('hi'), ['hi']);
});

test('the first sentence is said as soon as it is made, with only the next one being made', async () => {
    const speech = byHand();
    speech.speaker.say('This is the first one. This is the second one. This is the third one.', 'openai/tts/echo');
    await speech.settle();
    assert.deepEqual(speech.made, ['This is the first one.', 'This is the second one.']);
    await speech.finish('make This is the first one.');
    assert.deepEqual(speech.said, ['This is the first one.']);
    await speech.finish('make This is the second one.');
    assert.equal(speech.said.length, 1, 'one at a time');
    await speech.finish('say This is the first one.');
    assert.deepEqual(speech.said, ['This is the first one.', 'This is the second one.']);
    assert.equal(speech.made.length, 3);
});

test('a line that waited too long is dropped, and so are the oldest of too many', async () => {
    const speech = byHand();
    speech.speaker.say('line one', 'system');
    await speech.finish('make line one');
    for (const line of ['line two', 'line three', 'line four', 'line five', 'line six']) speech.speaker.say(line, 'system');
    await speech.finish('say line one');
    await speech.finish('make line four');
    assert.deepEqual(speech.said, ['line one', 'line four'], 'the newest three wait');
    speech.speaker.say('line seven', 'system');
    speech.time = 11000;
    speech.speaker.say('line eight', 'system');
    await speech.finish('make line five');
    await speech.finish('say line four');
    await speech.finish('say line five');
    await speech.finish('make line eight');
    assert.deepEqual(speech.said, ['line one', 'line four', 'line five', 'line eight']);
});

test('hushed, it stops at once, drops what waits, and says the next line as usual', async (t) => {
    t.mock.method(console, 'error', () => {});
    const speech = byHand();
    speech.speaker.say('line one', 'system');
    speech.speaker.say('line two', 'system');
    await speech.finish('make line one');
    speech.speaker.hush();
    assert.equal(speech.killed, 1);
    await speech.settle();
    speech.speaker.say('line three', 'system');
    await speech.finish('make line three', new Error('no voice today'));
    speech.speaker.say('line four', 'system');
    await speech.finish('make line four');
    assert.deepEqual(speech.said, ['line one', 'line four'], 'a line that can\'t be made leaves the next one be');
});

test('a player\'s new message stops what the bot is saying, and so does telling it to be quiet', async t => {
    const kills = [];
    t.mock.method(childProcess, 'spawn', () => {
        const player = Object.assign(new EventEmitter(), { kill() { kills.push('kill'); player.emit('exit', null); } });
        return player;
    });
    syncBuiltinESMExports();
    t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); setSettings({}); });
    const agent = speakingAgent(t, { listen_cooldown: 0 });
    agent.storeMessage = () => {};
    agent.answerMessage = async () => {};
    await agent.openChat('Let me tell you all about my day');
    await new Promise(resolve => setTimeout(resolve, 10));
    await agent.receiveMessage('Steve', 'wait');
    assert.deepEqual(kills, ['kill']);
    await agent.openChat('And another thing');
    await new Promise(resolve => setTimeout(resolve, 10));
    try { agent.shutUp(); } catch { /* the rest of the agent is not here */ }
    assert.deepEqual(kills, ['kill', 'kill']);
});
