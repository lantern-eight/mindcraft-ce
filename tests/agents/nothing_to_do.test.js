// SPDX-License-Identifier: CC0-1.0
// A bot with no job and no goal: what its Brain is told so that it does not wait for something that never comes, and that
// a bot nobody asked anything of stays quiet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BRAIN_TOOLS, WAKES } from '../../src/agent/agents/points.js';
import { attach } from '../helpers/attach.js';
import { call, goalsAtWork } from '../helpers/goals_at_work.js';

const turn = (...calls) => ['', calls];
const HOUR = 3600, NOTHING = /no goal is open, so nothing will wake you/;

test('a bot told only "hi" answers, and then asks nothing more', async t => {
    const { system, asked, pass } = goalsAtWork(t, { replies: [turn(call('say', { message: 'Hello!' }), call('wait'))] });
    await system.handleMessage('Sam', 'hi');
    await pass(5 * HOUR);
    assert.equal(asked.length, 1);
});

test('at the end of the last job, with no goal, the Brain is told that nothing will come, and so is its wait', async t => {
    for (const ends of [undefined, { work_done: false, blocked: true, chat_response: 'No trees here.' }]) {
        t.mock.timers.reset();
        const { system, asked, pass } = goalsAtWork(t, { jobs: [ends], replies: [turn(call('directTask', { objective: 'Get wood' }))] });
        await system.handleMessage('Sam', 'get some wood');
        await pass(5);
        assert.equal(asked.length, 2);
        assert.match(asked[1], NOTHING);
        assert.match(system.brain.message_history.at(-1).content, NOTHING);
        await pass(HOUR);
        assert.equal(asked.length, 2, 'and then it is left to wait');
    }
});

test('with a goal open, or for a helper, it is not', async t => {
    for (const helper of [false, true]) {
        t.mock.timers.reset();
        const { system, goals, asked, pass } = goalsAtWork(t, { profile: helper ? { agent_mode: 'helper' } : {}, replies: [turn(call('directTask', { objective: 'Get wood' }))] });
        if (!helper) goals.addGoal('house');
        await system.handleMessage('Sam', 'get some wood');
        await pass(5);
        assert.equal(asked.length, 2);
        assert.doesNotMatch(asked[1], NOTHING);
    }
});

test('it is told what will wake it as things are, and a helper that nothing will is not', async t => {
    const words = async (wakes, profile = {}) => {
        t.mock.timers.reset();
        const { system } = goalsAtWork(t, { profile });
        attach(system.agent, ctx => { for (const [i, when] of wakes.entries()) ctx.register(WAKES, { name: `w${i}`, when: () => when }); });
        return [await system.apply(call('wait'), 'Sam'), system.nothingUnderWay()];
    };
    for (const [wakes, until] of [[[], 'someone speaks to you'], [['it rains', null], 'someone speaks to you or it rains'], [['it rains', 'it snows'], 'someone speaks to you, it rains or it snows']])
        for (const told of await words(wakes)) assert.match(told, new RegExp(`no goal is open, so nothing will wake you until ${until}\\.$`));
    assert.deepEqual(await words(['it rains'], { agent_mode: 'helper' }), ['Waiting for relevant events.', 'No job is under way.']);
});

test('a short order of the Brain\'s own idea that went well leaves it with nothing, and it is told; one it was given is not', async t => {
    for (const own of [true, false]) {
        t.mock.timers.reset();
        const order = turn(call('step'));
        const { system, asked, pass } = goalsAtWork(t, { replies: own ? [turn(call('directTask', { objective: 'Get wood' })), order] : [order] });
        system.task.performSteps = () => Promise.resolve({ work_done: true, results: [] });
        attach(system.agent, ctx => ctx.register(BRAIN_TOOLS, { name: 'step', description: 'x', ends: true, perform: async (_agent, _args, { source }) => { await system.startSteps([{ action: 'consume', args: { item: 'bread' } }], source); return 'Under way.'; } }));
        await system.handleMessage('Sam', own ? 'get some wood' : 'eat something');
        await pass(5);
        assert.equal(asked.length, own ? 3 : 1);
        if (own) { assert.match(asked[2], /consume\(bread\)/); assert.match(asked[2], NOTHING); }
    }
});

test('finishing the last goal says that none is left', async t => {
    const { system, goals } = goalsAtWork(t);
    goals.addGoal('bed');
    goals.addGoal('food');
    assert.doesNotMatch(await system.apply(call('completeGoal', { name: 'bed' }), 'system'), /No goal is open/);
    assert.match(await system.apply(call('completeGoal', { name: 'food' }), 'system'), /food \(completed[^]*No goal is open/);
});

test('a last goal that closes by itself, as when a player hands over its items, is told of', async t => {
    for (const left of [false, true]) {
        t.mock.timers.reset();
        const { bot, goals, asked, pass } = goalsAtWork(t);
        goals.addGoal('wool', '', 1, [], { item: 'white_wool', count: 3 });
        if (left) goals.addGoal('house');
        bot.bag = [{ name: 'white_wool', count: 3 }];
        await pass(10);
        assert.equal(asked.length, left ? 0 : 1);
        if (!left) { assert.match(asked[0], /your goal "wool"/); assert.match(asked[0], NOTHING); }
    }
});

test('one that closes while the Brain is at something, or with a short order, is told of after that, unless there is more to do by then', async t => {
    for (const how of ['busy', 'short order', 'more to do']) {
        t.mock.timers.reset();
        const { bot, system, goals, asked, pass } = goalsAtWork(t);
        const wool = () => { bot.bag = [{ name: 'white_wool', count: 3 }]; };
        goals.addGoal('wool', '', 1, [], { item: 'white_wool', count: 3 });
        if (how === 'short order') {
            system.task.performSteps = () => { wool(); return Promise.resolve({ work_done: true, results: [] }); };
            system.said = { who: 'Sam', text: 'take this' };
            await system.startSteps([{ action: 'goToPlayer', args: { player_name: 'Sam' } }], 'Sam');
            system.said = null;
        } else {
            system.agent.prompting = 1;
            wool();
            await pass(10);
            assert.equal(goals.getGoal('wool').status, 'completed');
            assert.equal(asked.length, 0);
            if (how === 'more to do') goals.addGoal('house');
            system.agent.prompting = 0;
        }
        await pass(10);
        assert.equal(asked.length, how === 'more to do' ? 0 : 1, how);
        if (asked.length) assert.match(asked[0], /your goal "wool"/);
    }
});

test('what a person asked for comes back in their own words when no goal is left, once', async t => {
    const aim = 'Get yourself full diamond armor. Get a bed and food first.';
    const { system, goals, asked, pass } = goalsAtWork(t, { replies: [
        turn(call('addGoal', { name: 'bed and food' }), call('directTask', { objective: 'Find a sheep' })), turn(call('completeGoal', { name: 'bed and food' }), call('wait')),
    ] });
    await system.handleMessage('Sam', aim);
    await pass(2);
    const told = system.brain.message_history.filter(({ content }) => content.includes(`"${aim}"`));
    assert.equal(told.length, 1);
    assert.match(told[0].content, /Sam/);
    assert.match(asked[1], /Task done/);
    assert.doesNotMatch(asked[1], /Get yourself/, 'not while a goal is open');
    goals.addGoal('x');
    assert.doesNotMatch(await system.apply(call('completeGoal', { name: 'x' }), 'system'), /Get yourself/);
});

test('with no goal of its own made of it, it comes back at the end of the job; words that led to no job do not', async t => {
    const { system, asked, pass } = goalsAtWork(t, { replies: [turn(call('directTask', { objective: 'Get wood' })), turn(call('wait')), turn(call('say', { message: 'Hello!' }))] });
    await system.handleMessage('Sam', 'I want a castle');
    await pass(2);
    assert.match(asked[1], /Task done[^]*Sam[^]*"I want a castle"/);
    await system.handleMessage('Sam', 'hi');
    assert.equal(system.asked.words(), '');
});

test('what is done or called off is not brought up again, and what is says how long ago it was asked for', async t => {
    const iron = turn(call('directTask', { objective: 'Get iron' }));
    const ends = {
        done: { replies: [iron] },
        'called off': { replies: [iron, turn(call('stopTask'), call('say', { message: 'Fine.' }))], jobs: [new Promise(() => {})], says: 'never mind' },
        'not done': { replies: [iron], jobs: [{ work_done: false, blocked: true, chat_response: 'None here.' }], left: true },
    };
    for (const [how, { replies, jobs, says, left = false }] of Object.entries(ends)) {
        t.mock.timers.reset();
        const { system, goals, pass } = goalsAtWork(t, { replies, jobs });
        goals.addGoal('farm');
        await system.handleMessage('Sam', 'get me 10 iron');
        await pass(3);
        if (says) await system.handleMessage('Sam', says);
        await pass(3 * HOUR);
        const told = await system.apply(call('completeGoal', { name: 'farm' }), 'system');
        if (left) assert.match(told, /Sam asked for this 3 hours ago: "get me 10 iron"/, how);
        else assert.doesNotMatch(told, /10 iron/, how);
    }
});

test('calling off an errand leaves the words of another that has a goal', async t => {
    const { system, pass } = goalsAtWork(t, { jobs: [new Promise(() => {})], replies: [turn(call('addGoal', { name: 'house' }), call('wait')), turn(call('directTask', { objective: 'Get iron' })), turn(call('stopTask'), call('say', { message: 'Fine.' }))] });
    for (const said of ['build a house by the lake', 'get me 10 iron', 'never mind the iron']) { await system.handleMessage('Sam', said); await pass(1); }
    assert.match(await system.apply(call('completeGoal', { name: 'house' }), 'system'), /"build a house by the lake"/);
});

test('it is there after a restart, and gone when a player says stop', async t => {
    const first = goalsAtWork(t, { replies: [turn(call('addGoal', { name: 'house' }), call('wait'))] });
    await first.system.handleMessage('Sam', 'build a house by the lake');
    const saved = JSON.parse(JSON.stringify(first.system.snapshot()));
    t.mock.timers.reset();
    const second = goalsAtWork(t);
    second.system.restore(saved);
    second.system.onSpawn();
    assert.match(await second.system.apply(call('completeGoal', { name: 'house' }), 'system'), /"build a house by the lake"/);
    await first.system.handleMessage('Sam', 'stop');
    assert.equal(first.system.asked.words(), '');
});
