// SPDX-License-Identifier: CC0-1.0
// A lead and its helper: what the lead tells wakes the helper, what the helper answers wakes nobody.
import test from 'node:test';
import assert from 'node:assert/strict';
import { kernelFor } from '../../src/agent/framework/index.js';
import { calls, settled, team } from '../helpers/team.js';

for (const method of ['log', 'warn']) console[method] = () => {};
const say = message => calls(['say', { message }]);

test('a lead has a tool to tell its helper something, and nobody else has one', async t => {
    const { Andy, Tess, Mia } = await team(t, { Andy: {}, Tess: { lead: 'Andy' }, Mia: {} });
    assert.ok(Andy.tools().includes('tell'));
    assert.ok(!Tess.tools().includes('tell') && !Mia.tools().includes('tell'));
});

test('a lead that wants a conversation with its helper hears of the tool, and one with another bot is for a job', async t => {
    const { Andy, Tess } = await team(t, { Andy: {}, Tess: { lead: 'Andy' }, Mia: {} });
    const talkTo = (bot, name) => bot.use('startConversation', { player_name: name, message: 'get 3 wool' });
    await assert.rejects(talkTo(Andy, 'Tess'), /Unknown Brain tool 'startConversation'\. tell does it\./);
    await assert.rejects(talkTo(Andy, 'Mia'), /It is for a job: give one with directTask\./);
    await assert.rejects(talkTo(Tess, 'Andy'), /It is for a job: give one with directTask\./);
});

test('what its lead tells it wakes the helper, and the answer is a note that wakes nobody', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [say('I have two wool. I get one more.')] } } });
    assert.equal(await Andy.use('tell', { to: 'Tess', message: 'get 3 wool', order: false }), 'Tess has it.');
    await settled();
    assert.deepEqual(Tess.asked(), ['Andy: get 3 wool']);
    await pass(120);
    assert.deepEqual(Andy.noted(), ['Tess told you: "I have two wool. I get one more."']);
    assert.deepEqual(Andy.asked(), []);
    assert.deepEqual([...Andy.said, ...Tess.said], [], 'none of it is in the game\'s chat');
});

test('two bots that always have something to say stop after one answer', async t => {
    let lines = 0;
    const { Andy, Tess, pass } = await team(t, {
        Andy: { replies: { brain: () => calls(['tell', { to: 'Tess', message: `How many sheep are at place ${++lines}?` }]) } },
        Tess: { lead: 'Andy', replies: { brain: () => say(`There are some sheep by lake ${++lines}, what now?`) } },
    });
    await Andy.hears('say hello to Tess');
    await pass(1800);
    assert.equal(Andy.asked().length, 1);
    assert.equal(Tess.asked().length, 1);
    assert.equal(Andy.noted().filter(note => note.includes('sheep')).length, 1);
});

test('a helper is told whom it helps, and its lead is not told that of itself', async t => {
    const { Andy, Tess } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    assert.match(Tess.instructions(), /You help Andy/);
    assert.equal(Tess.instructions('task'), '');
    assert.doesNotMatch(Andy.instructions(), /help/);
});

test('a line in open chat that calls the helper, or everyone, reaches it too', async t => {
    for (const [line, reaches] of [['Tess, come here', true], ['Nice. Tess, bring Sam the bread!', true], ['come here everyone', true], ['I give Tess some iron later', false], ['Sam, come here', false], ['I go and look for sheep', false]]) {
        const { Andy, Tess, pass } = await team(t, { Andy: { replies: { brain: [say(line)] } }, Tess: { lead: 'Andy' } });
        await Andy.hears('what now');
        await pass(10);
        assert.deepEqual(Andy.said, [line]);
        assert.deepEqual(Tess.asked(), reaches ? [`Andy: ${line}`] : [], line);
        assert.equal(Tess.told().includes('Chat you overheard'), !reaches, `${line}: heard once`);
        t.mock.timers.reset();
    }
});

test('a thing said in chat and told with the tool reaches the helper once', async t => {
    const both = calls(['say', { message: 'Tess, get 3 wool please' }], ['tell', { to: 'Tess', message: 'Get 3 wool please.' }]);
    const { Andy, Tess, pass } = await team(t, { Andy: { replies: { brain: [both] } }, Tess: { lead: 'Andy' } });
    await Andy.hears('we need a bed');
    await pass(10);
    assert.equal(Tess.asked().length, 1);
    assert.match(await Andy.use('tell', { to: 'Tess', message: 'get 3 wool, please' }), /Not sent: Tess had this from you \d+ s ago\./);
    assert.equal(await Andy.use('tell', { to: 'Tess', message: 'get 5 wool, please' }), 'Tess has it.');
    await pass(60);
    assert.equal(await Andy.use('tell', { to: 'Tess', message: 'get 5 wool, please' }), 'Tess has it.', 'and again after a minute');
});

test('a helper that is not in the game can\'t be told, and the tool is there for a while yet', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    Tess.leave();
    await assert.rejects(Andy.use('tell', { to: 'Tess', message: 'come here' }), /not in the game/);
    await pass(300);
    assert.ok(Andy.tools().includes('tell'));
    await pass(400);
    assert.ok(!Andy.tools().includes('tell'));
});

test('a helper tells its lead nothing twice, and answers what it is asked', async t => {
    const line = 'The cave behind the hill is full of iron.';
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [say(line), say(line), say(line)] } } });
    for (const message of ['I go to the village', 'I am at the village now', 'what is behind the hill?']) { await Andy.use('tell', { to: 'Tess', message }); await pass(20); }
    assert.deepEqual(Andy.noted(), [`Tess told you: "${line}"`, `Tess told you: "${line}"`]);
});

test('with the bots\' talk shown in chat, both sides are, and neither overhears itself', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [say('On my way to the hill.')] } } }, { config: { chat_bot_messages: true } });
    await Andy.use('tell', { to: 'Tess', message: 'come to the hill' });
    await pass(10);
    assert.deepEqual(Andy.said, ['(To Tess) come to the hill']);
    assert.deepEqual(Tess.said, ['(To Andy) On my way to the hill.']);
    assert.deepEqual([Andy.told(), Tess.told()].filter(text => text.includes('overheard')), []);
    assert.equal(Tess.asked().length, 1);
});

test('a lead\'s stop stops its helper', async t => {
    const { Andy, Tess } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    await Andy.use('tell', { to: 'Tess', message: 'stop' });
    await settled();
    assert.equal(Tess.system.held, true);
    assert.deepEqual(Tess.asked(), []);
});

test('a helper without its lead in the game answers in open chat', async t => {
    const { Andy, Tess } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    Andy.leave();
    await Tess.agent.routeResponse('Andy', 'I have the wool now.');
    await settled();
    assert.deepEqual(Tess.said, ['I have the wool now.']);
});

test('a helper that a player told to be quiet says so, and does nothing', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    Tess.agent.shut_up = true;
    await Andy.use('tell', { to: 'Tess', message: 'come here' });
    await pass(10);
    assert.deepEqual(Tess.asked(), []);
    assert.match(Andy.noted().join(), /Tess told you: "A player told me to be quiet/);
});

test('told to be quiet, a helper reports to its lead and not in chat', async t => {
    for (const quiet of [false, true]) {
        t.mock.timers.reset();
        const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } }, { config: { chat_bot_messages: true } });
        await Andy.use('tell', { to: 'Tess', message: 'get 3 wool', order: true });
        await pass(10);
        Tess.agent.shut_up = quiet;
        Tess.goals.complete('get 3 wool', Tess.bot);
        await pass(5);
        assert.deepEqual(Andy.noted().filter(note => note.includes('Done')), ['Tess told you: "Done: get 3 wool"']);
        assert.deepEqual(Tess.said, quiet ? [] : ['(To Andy) Done: get 3 wool']);
    }
});

test('two bots that are to help each other: the log says once that one of them can\'t', async t => {
    const warned = [];
    t.mock.method(console, 'warn', (...words) => warned.push(words.join(' ')));
    const { pass } = await team(t, { Andy: { lead: 'Tess' }, Tess: { lead: 'Andy' } });
    await pass(300);
    assert.deepEqual(warned.filter(line => line.includes('helper')), ['[teamwork] Tess can\'t be the helper of Andy, which is its helper']);
});

test('a bot that is no helper has no lead, and one that stops being a helper is none of its lead\'s any more', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' }, Mia: { lead: 'Andy', agent_mode: 'companion' } });
    await assert.rejects(Andy.use('tell', { to: 'Mia', message: 'come here' }), /Mia is no helper of yours\. You have: Tess/);
    kernelFor(Tess.agent).dispose();
    await pass(5);
    assert.ok(!Andy.tools().includes('tell'));
});
