// SPDX-License-Identifier: CC0-1.0
// An order of a lead's stays a goal of its helper's until it is done or given up, and the lead is told which.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BRAIN_TOOLS } from '../../src/agent/agents/points.js';
import { installGoalKeeping } from '../../src/agent/goal_keeping/install.js';
import { attach } from '../helpers/attach.js';
import { calls, settled, team } from '../helpers/team.js';

for (const method of ['log', 'warn']) console[method] = () => {};
const order = (message, more = {}) => ({ to: 'Tess', message, order: true, ...more });
const openOrders = tess => tess.goals.listGoals().filter(goal => goal.status !== 'completed').map(goal => goal.name);

test('an order is a goal of the helper from when it hears it, and what is no order is none', async t => {
    const { Andy, Tess } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    assert.match(await Andy.use('tell', order('Tess, get 3 wool')), /^Tess has it/);
    await settled();
    assert.deepEqual(openOrders(Tess), ['get 3 wool']);
    assert.match(Tess.system.brain.message_history.findLast(({ role }) => role === 'user').content, /get 3 wool \(active, priority 2\): An order of Andy's\./);
    await Andy.use('tell', { to: 'Tess', message: 'get used to it, the nights are long', order: false });
    await settled();
    assert.deepEqual(openOrders(Tess), ['get 3 wool']);
});

test('an order done is told once, with no model asked', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(['completeGoal', { name: 'get 3 wool' }])] } } });
    await Andy.use('tell', order('get 3 wool'));
    await pass(120);
    assert.deepEqual(Andy.noted(), ['Tess told you: "Done: get 3 wool"']);
    assert.deepEqual(Andy.asked(), []);
    assert.match(Andy.told(), /Last order: "get 3 wool", done \d+ min ago\./);
});

test('an order given up is told as not done, with what stood in the way', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: {
        brain: [calls(['directTask', { objective: 'Get 3 wool' }]), calls(['removeGoal', { name: 'get 3 wool' }])], task: [['', [{ id: 'b', name: 'taskBlocked', arguments: { reason: 'there is no sheep for 200 blocks' } }]]],
    } } });
    await Andy.use('tell', order('get 3 wool'));
    await pass(20);
    assert.deepEqual(openOrders(Tess), []);
    assert.match(Andy.noted().at(-1), /^Tess told you: "Not done, and given up: get 3 wool\. .*no sheep for 200 blocks/);
    assert.match(Andy.told(), /Last order: "get 3 wool", given up/);
});

test('a newer order leaves the older one a goal, and the lead reads of both', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    await Andy.use('tell', order('get 3 wool'));
    await pass(120);
    await Andy.use('tell', order('light the cave'));
    await pass(60);
    assert.deepEqual(openOrders(Tess), ['get 3 wool', 'light the cave']);
    assert.match(Andy.told(), /Orders: "get 3 wool", not done after 3 min; "light the cave", not done after 1 min\./);
    await Andy.use('tell', order('get 3 wool'));
    await settled();
    assert.equal(openOrders(Tess).length, 2, 'told again it is the same one');
});

/** Gives each bot a tool, `quick`, for a short order: a walk that takes so many seconds. */
const walks = (seconds = 0) => ({ also({ agent }) {
    attach(agent, ctx => ctx.register(BRAIN_TOOLS, { name: 'quick', description: 'Comes.', ends: true, perform: async (_agent, _args, { source }) => {
        await agent.agentSystem.startSteps([{ action: 'goToPlayer', args: { player_name: source } }], source);
        return 'Under way.';
    } }));
    const done = { work_done: true, results: [] };
    agent.agentSystem.task.performSteps = () => (seconds ? new Promise(resolve => setTimeout(() => resolve(done), seconds * 1000)) : Promise.resolve(done));
} });
const wool = ['directTask', { objective: 'Get 3 wool' }];

test('an order that comes while the Brain is at the one before is kept apart from it', async t => {
    const replies = [calls(['quick', {}]), calls(wool)];
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: {
        brain: () => new Promise(resolve => setTimeout(() => resolve(replies.shift() ?? calls(['wait'])), 4000)),
    } } }, walks(10));
    await Andy.use('tell', order('come here'));
    await Andy.use('tell', order('get 3 wool'));
    await pass(60);
    assert.deepEqual(Andy.noted(), ['Tess told you: "Done: come here"']);
    assert.deepEqual(openOrders(Tess), ['get 3 wool']);
});

test('an order is not done with its first short step while there is more to it', async t => {
    for (const seconds of [0, 10]) {
        t.mock.timers.reset();
        const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(['quick', {}], wool)] } } }, walks(seconds));
        await Andy.use('tell', order('get 3 wool'));
        await pass(20);
        assert.match(Tess.asked().at(-1), /Task done/);
        assert.deepEqual(Andy.noted(), []);
        assert.deepEqual(openOrders(Tess), ['get 3 wool']);
    }
});

test('an order told again is not done because it was the last time', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(['quick', {}]), calls(['wait'])] } } }, walks());
    await Andy.use('tell', order('come here'));
    await pass(300);
    assert.match(await Andy.use('tell', order('come here')), /^Tess has it/);
    await settled();
    assert.deepEqual(openOrders(Tess), ['come here']);
});

test('a lead\'s order is no idea of the helper\'s own: it is not asked whether it still wants it, and can wait until it is asked for', async t => {
    for (const putOff of [false, true]) {
        t.mock.timers.reset();
        const replies = putOff ? [calls(['updateGoal', { name: 'guard the gate', wait_for: 'asked' }])] : [];
        const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: replies } } }, { also: ({ agent }) => installGoalKeeping(agent, { config: { goal_keeping: true } }) });
        await Andy.use('tell', order('guard the gate'));
        await pass(3 * 3600, 30);
        assert.deepEqual(Tess.asked().filter(text => /still what you want|nobody asked/.test(text)), []);
        assert.equal(Tess.goals.getGoal('guard the gate').status, putOff ? 'waiting' : 'active');
    }
});

test('a short order carried out in the same reply is done with its last step', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(['quick', {}])] } } }, walks());
    await Andy.use('tell', order('come here'));
    await pass(10);
    assert.deepEqual(openOrders(Tess), []);
    assert.equal(Tess.asked().length, 1, 'and its Brain is not asked about it again');
    assert.deepEqual(Andy.noted(), ['Tess told you: "Done: come here"']);
});

test('a helper with an order open and nothing under way is asked about it again', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    await Andy.use('tell', order('get 3 wool'));
    await pass(60);
    assert.match(Tess.asked()[1], /your goals are not done/);
});

test('a lead\'s stop takes back what it ordered', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    await Andy.use('tell', order('get 3 wool'));
    await pass(5);
    await Andy.use('tell', order('stop'));
    await pass(5);
    assert.deepEqual(openOrders(Tess), []);
    assert.deepEqual(Andy.noted().filter(note => note.includes('wool')), []);
    assert.match(Andy.told(), /told to stop \d+ s ago, right here.* Last order: "get 3 wool", stopped by you\./);
});

test('an order called out in chat is one too', async t => {
    for (const [line, orders] of [['Tess, get me 3 wool!', ['get me 3 wool!']], ['Tess, I am at the lake. Can you come here?', ['I am at the lake. Can you come here?']], ['Well done Tess', []]]) {
        const { Andy, Tess, pass } = await team(t, { Andy: { replies: { brain: [calls(['say', { message: line }])] } }, Tess: { lead: 'Andy' } });
        await Andy.hears('what now');
        await pass(5);
        assert.deepEqual(openOrders(Tess), orders, line);
        t.mock.timers.reset();
    }
});

test('what a helper says of its own accord goes to its lead', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(['wait']), calls(['say', { message: 'No sheep anywhere near the lake.' }])] } } });
    await Andy.use('tell', order('get 3 wool'));
    await pass(60);
    assert.deepEqual(Andy.noted(), ['Tess told you: "No sheep anywhere near the lake."']);
    assert.deepEqual(Tess.said, []);
});

test('an order outlives a restart of the helper', async t => {
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy' } });
    await Andy.use('tell', order('get 3 wool'));
    await settled();
    const saved = JSON.parse(JSON.stringify(Tess.system.snapshot()));
    Tess.goals.goals = [];
    Tess.goals.restore(saved.goals);
    await pass(120);
    assert.match(Andy.told(), /"get 3 wool", not done after 2 min/);
    Tess.goals.complete('get 3 wool', Tess.bot);
    await settled();
    assert.deepEqual(Andy.noted().at(-1), 'Tess told you: "Done: get 3 wool"');
});
