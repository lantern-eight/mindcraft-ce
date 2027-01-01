// SPDX-License-Identifier: CC0-1.0
// What the bot has to tell in passing: to each of its models once, under what it reads next, and never a reason to wake one
// (src/agent/turn/news.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEWS } from '../../src/agent/turn/points.js';
import { withNews } from '../../src/agent/turn/result.js';
import { BrainAgent } from '../../src/agent/agents/brain.js';
import { TaskAgent } from '../../src/agent/agents/task.js';
import { MessageQueue } from '../../src/agent/message_queue.js';
import { setSettings } from '../../src/agent/settings.js';
import { attach } from '../helpers/attach.js';

const HERE = { x: 0, y: 64, z: 0 };

/** An agent, and `note(...notes)`, which leaves them for its models. */
function makeAgent(t, settings = {}) {
    setSettings({ notes_per_call: 5, agent_max_steps: 5, agent_max_tool_calls: 10, max_tool_calls_per_response: 10, tool_narration: 'none', ...settings });
    t.after(() => setSettings({}));
    const agent = { name: 'Andy', bot: { entity: { position: HERE } } }, waiting = [];
    attach(agent, ctx => ctx.register(NEWS, { name: 'test', fresh: () => waiting.splice(0) }));
    return { agent, note: (...notes) => waiting.push(...notes) };
}

/** A kind of thing to come across, and a sight of it: `n` of them so many blocks off. */
function kind(name, rarity) {
    const line = whats => {
        const there = whats.filter(({ gone }) => !gone);
        return there.length ? { text: `You came across ${there.reduce((sum, { n }) => sum + n, 0)} ${name}.`, distance: Math.min(...there.map(({ away }) => away)) } : null;
    };
    return (n, away) => ({ what: { n, away }, line, rarity, name });
}
const sand = kind('sand', 1), iron = kind('iron_ore', 4), chest = kind('chest', 7);

const told = (agent, reader = 'task') => withNews(agent, reader, '').split('\n').filter(Boolean);

test('each reader is told once, whoever was told before', t => {
    const { agent, note } = makeAgent(t);
    note('The glass should be done.', chest(1, 9));
    assert.equal(withNews(agent, 'task', 'Dug.'), 'Dug.\nThe glass should be done.\nYou came across 1 chest.');
    assert.equal(withNews(agent, 'task', 'Dug.'), 'Dug.');
    note(iron(3, 5));
    assert.deepEqual(told(agent, 'brain'), ['The glass should be done.', 'You came across 1 chest.', 'You came across 3 iron_ore.']);
    assert.deepEqual(told(agent, 'brain'), []);
    assert.deepEqual(told(agent), ['You came across 3 iron_ore.']);
});

test('the rarest and nearest go first, one line for each kind, and the rest is named', t => {
    const { agent, note } = makeAgent(t, { notes_per_call: 3 });
    const gold = kind('gold_ore', 4);
    note(sand(60, 2), iron(2, 30), gold(1, 8), sand(5, 1), chest(1, 40), iron(4, 12), 'The glass should be done.', 'So should the iron.');
    assert.deepEqual(told(agent), ['The glass should be done.', 'So should the iron.', 'You came across 1 chest.', 'You came across 1 gold_ore.',
        'You came across 6 iron_ore.', 'You came across more, and !recall has where: sand.']);
    assert.deepEqual(told(agent), [], 'what was left out is not told at the next call');
});

test('what was left out is named shortly however much it is', t => {
    const { agent, note } = makeAgent(t, { notes_per_call: 1 });
    note(...Array.from({ length: 12 }, (_, i) => kind(`kind_${i}`, 1)(1, i)));
    assert.deepEqual(told(agent), ['You came across 1 kind_0.',
        'You came across more, and !recall has where: kind_1, kind_2, kind_3, kind_4, kind_5, kind_6, kind_7, kind_8 and 3 other kinds.']);
});

test('with the setting at 0 only what has happened is told', t => {
    const { agent, note } = makeAgent(t, { notes_per_call: 0 });
    note(chest(1, 3), 'The glass should be done.');
    assert.deepEqual(told(agent), ['The glass should be done.']);
});

test('what is gone by the time it would be told is not told', t => {
    const { agent, note } = makeAgent(t);
    const vein = iron(4, 3);
    note(vein);
    assert.deepEqual(told(agent), ['You came across 4 iron_ore.']);
    vein.what.gone = true; // the Task dug it out before the Brain was asked anything
    assert.deepEqual(told(agent, 'brain'), []);
});

test('what an answer tells of already is not told under it, and is told to who reads another', t => {
    const { agent, note } = makeAgent(t);
    note({ ...chest(1, 9), said: 'Standing there: 1 chest.' }, iron(3, 5));
    assert.equal(withNews(agent, 'task', 'Looked around.\nStanding there: 1 chest.'), 'Looked around.\nStanding there: 1 chest.\nYou came across 3 iron_ore.');
    assert.deepEqual(told(agent), [], 'it had it from the answer');
    assert.deepEqual(told(agent, 'brain'), ['You came across 1 chest.', 'You came across 3 iron_ore.']);
});

test('what has happened is worded as each reader reads it, and dropped when it no longer holds', t => {
    const { agent, note } = makeAgent(t);
    t.mock.method(console, 'warn', () => {});
    const bag = [];
    let furnace = 'glass';
    note('The gate is open.', () => `Your pickaxe broke. ${bag.length ? `You have: ${bag.join(', ')}.` : 'You have no other.'}`,
        () => { throw new Error('no world'); }, () => (furnace ? `The ${furnace} should be done.` : null));
    assert.deepEqual(told(agent), ['The gate is open.', 'Your pickaxe broke. You have no other.', 'The glass should be done.']);
    bag.push('stone_pickaxe');
    furnace = null;
    assert.deepEqual(told(agent, 'brain'), ['The gate is open.', 'Your pickaxe broke. You have: stone_pickaxe.']);
    assert.deepEqual([told(agent), told(agent, 'brain')], [[], []]);
});

test('a bot that stands nowhere is told once it does, and a teller that fails keeps nobody else from telling', t => {
    const { agent, note } = makeAgent(t);
    t.mock.method(console, 'warn', () => {});
    attach(agent, ctx => ctx.register(NEWS, { name: 'broken', fresh() { throw new Error('no world'); } }));
    agent.bot.entity = null;
    note(chest(1, 3), 'The glass should be done.');
    assert.deepEqual(told(agent), []);
    agent.bot.entity = { position: HERE };
    assert.deepEqual(told(agent), ['The glass should be done.', 'You came across 1 chest.']);
});

test('a reader that never asks costs no more than the last notes', t => {
    const { agent, note } = makeAgent(t);
    for (let i = 0; i < 500; i++) { note(`note ${i}`); told(agent); }
    const late = told(agent, 'brain');
    assert.deepEqual([late.length, late[0], late.at(-1)], [200, 'note 300', 'note 499']);
});

test('the Task is told under a tool\'s result, the Brain under its next message, and neither reads the other\'s copy', async t => {
    const { agent, note } = makeAgent(t);
    const asked = [];
    Object.assign(agent, {
        history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, routeResponse: () => Promise.resolve(),
        prompter: { profile: { tool_narration: 'none' },
            requestTools: history => { asked.push([...history]); return Promise.resolve(asked.length === 1 ? ['', [{ id: 'a', name: 'stats', arguments: {} }]] : ['', [{ id: 'b', name: 'taskDone', arguments: { summary: 'done' } }]]); },
            handleRequest: () => Promise.resolve(['', [{ id: 'c', name: 'wait', arguments: {} }]]) },
    });
    Object.assign(agent.bot, { health: 20, food: 20, game: { dimension: 'overworld', gameMode: 'survival' }, time: { timeOfDay: 0 }, inventory: { items: () => [], slots: [] } });
    note(chest(1, 3));
    const task = new TaskAgent(agent), brain = new BrainAgent(agent, new MessageQueue());
    await task.runLoop([{ role: 'user', content: 'Look about' }], null, false);
    assert.match(asked[1].at(-1).content, /\nYou came across 1 chest\.$/);
    assert.doesNotMatch(JSON.stringify(task.lastResults), /chest/, 'the results handed to the Brain are the tools\' own');
    await brain.processRequest('system', 'Periodic status: still at it');
    await brain.processRequest('system', 'Periodic status: still at it');
    assert.deepEqual(brain.message_history.filter(({ role }) => role === 'user').map(({ content }) => content.includes('You came across 1 chest.')), [true, false]);
});
