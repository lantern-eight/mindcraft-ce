// SPDX-License-Identifier: CC0-1.0
// What is worth saying to another bot (src/agent/bot_talk.js), told from the words alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { asksSomething, createBotTalk } from '../src/agent/bot_talk.js';

test('a question, an order and a plea ask for something, and "stay put" does not', () => {
    for (const text of ['How much iron have you?', 'Bring me the torches.', 'I am at the table. Come here, Bob.', 'I need three planks', '!givePlayer("Bob", "oak_log", 3)'])
        assert.equal(asksSomething(text), true, text);
    for (const text of ['Still dark out. Staying put.', 'Stay put, both of you.', 'Good. Two sheep by the pond.', 'I went to get wood.']) assert.equal(asksSomething(text), false, text);
});

test('a line is news unless one lately told the same, whatever its minutes', () => {
    let time = 0;
    const talk = createBotTalk({ now: () => time });
    const first = 'Sealed in with a torch by the chest. Seven minutes to light.';
    assert.equal(talk.isNews(first), true);
    talk.say(first);
    assert.equal(talk.isNews('By the chest, sealed in, with a torch. Six minutes to light.'), false);
    assert.equal(talk.isNews('Still dark out. Staying put.'), false, 'nothing in it');
    assert.equal(talk.isNews('A creeper blew the chest open.'), true);
    assert.equal(talk.isNews('Sealed in by the chest with a torch. Are you?'), true, 'it asks');
    talk.say('Wall laid from (-548, 67, -248).');
    assert.equal(talk.isNews('Wall laid from (-541, 67, -240).'), true, 'another place');
    time = 20 * 60_000;
    assert.equal(talk.isNews(first), true, 'long ago');
});
