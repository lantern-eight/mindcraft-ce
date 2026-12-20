import test from 'node:test';
import assert from 'node:assert/strict';
import { Agent } from '../src/agent/agent.js';
import { setSettings } from '../src/agent/settings.js';
import { serverProxy } from '../src/agent/mindserver_proxy.js';

test('max_ingame_chat_chars falls back to 1000 for older saved settings without the key', async t => {
    setSettings({ only_chat_with: [], chat_ingame: true, speak: false, language: 'en', max_ingame_chat_chars: undefined });
    const outputs = [];
    t.mock.method(serverProxy, 'getSocket', () => ({ emit: (...args) => outputs.push(args) }));
    const agent = new Agent();
    agent.name = 'OldSettingsBot';
    const sent = [];
    agent.bot = { supportFeature: () => false, chat: message => sent.push(message) };
    const full = 'x'.repeat(1200);
    await agent.openChat(full);
    assert.equal(sent[0].length, 1000);
    assert.ok(sent[0].endsWith('...'));
    assert.equal(outputs.find(args => args[0] === 'bot-output')[2], full);
    setSettings({});
});

test('only_chat_with whispers the cut message and still shows all of it on the MindServer page', async t => {
    setSettings({ only_chat_with: ['Ann'], chat_ingame: true, speak: false, language: 'en', max_ingame_chat_chars: 20 });
    const outputs = [];
    t.mock.method(serverProxy, 'getSocket', () => ({ emit: (...args) => outputs.push(args) }));
    const agent = new Agent();
    agent.name = 'WhisperBot';
    const whispered = [];
    agent.bot = { supportFeature: () => false, whisper: (to, message) => whispered.push([to, message]) };
    const full = 'a long answer for Ann only';
    await agent.openChat(full);
    assert.deepEqual(whispered, [['Ann', 'a long answer for...']]);
    assert.equal(outputs.find(args => args[0] === 'bot-output')[2], full);
    setSettings({});
});
