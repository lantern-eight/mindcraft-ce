// SPDX-License-Identifier: CC0-1.0
// An order of a lead's stays a goal of its helper's until it is done or given up, and the lead is told which.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BRAIN_TOOLS } from '../../src/agent/agents/points.js';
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

test('a short order carried out in the same reply is done with its last step', async t => {
    const comes = agent => ({ name: 'quick', description: 'Comes.', perform: async (_agent, _args, { source }) => { await agent.agentSystem.startSteps([{ action: 'goToPlayer', args: { player_name: source } }], source); return 'Under way.'; }, ends: true });
    const { Andy, Tess, pass } = await team(t, { Andy: {}, Tess: { lead: 'Andy', replies: { brain: [calls(['quick', {}])] } } }, { also: ({ agent }) => {
        attach(agent, ctx => ctx.register(BRAIN_TOOLS, comes(agent)));
        agent.agentSystem.task.performSteps = () => Promise.resolve({ work_done: true, results: [] });
    } });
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
