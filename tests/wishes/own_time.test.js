// SPDX-License-Identifier: CC0-1.0
// A busy companion's own time: one turn at something it likes after a good stretch of work, then back to its goals, and
// never while a person waits for something. And what a profile's `likes` does to the ideas a bot is given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { offerMessage } from '../../src/agent/turn/message.js';
import { installWishes } from '../../src/agent/wishes/install.js';
import { someIdeas } from '../../src/agent/wishes/ideas.js';
import { setSettings } from '../../src/agent/settings.js';
import { DIARY } from '../../src/agent/diary/points.js';
import { answer } from '../helpers/slots.js';

const call = (name, args = {}) => ({ id: `${name}-call`, name, arguments: args });
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

function setup(t, { minutes = 40, profile = {}, mode = 'companion' } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 12) });
    setSettings({ agent_max_steps: 8, max_messages: 100 });
    const asked = [], replies = [];
    const bot = Object.assign(new EventEmitter(), { username: 'Andy', entity: { position: new Vec3(0, 64, 0) }, entities: {}, players: { Andy: { username: 'Andy' }, Sam: { username: 'Sam' } },
        inventory: { items: () => [] }, game: { dimension: 'overworld' }, health: 20, food: 20, time: { timeOfDay: 1000 },
        nearestEntity: match => Object.values(bot.entities).find(match) ?? null });
    const agent = { name: 'Andy', bot, blocked_actions: [], isIdle: () => true, actions: { stop: () => Promise.resolve() },
        history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, routeResponse: () => Promise.resolve(),
        prompter: { use_brain: true, profile: { use_rp_agent: false, ...profile }, selectTaskModel: () => null,
            handleRequest: (_role, messages) => { asked.push(messages.at(-1).content); return Promise.resolve(['', [replies.shift() ?? call('wait')]]); } } };
    const system = agent.agentSystem = new AgentSystem(agent);
    let finish;
    system.task.runLoop = () => new Promise(resolve => { finish = result => resolve({ work_done: true, ...result }); });
    system.onSpawn();
    installWishes(agent, { config: { wishes: true, own_time_minutes: minutes, agent_mode: mode } });
    const pass = async seconds => { for (let i = 0; i < seconds; i += 5) { t.mock.timers.tick(5000); await settle(); } };
    /** A job of so many minutes, and the request that comes after it: what the Brain was told, or null. */
    const job = async (mins, { source = 'system', objective = 'Mine stone' } = {}) => {
        if (!system.currentDirective) await system.startDirective({ objective }, source);
        await settle();
        await pass(mins * 60);
        const before = asked.length;
        finish({});
        await settle(); t.mock.timers.tick(300); await settle();
        return asked.slice(before).join('\n') || null;
    };
    return { agent, bot, system, goals: system.brain.goals, asked, replies, pass, job };
}
const OWN = /one turn at something for yourself/;

test('after a stretch of work the bot gets one turn at what it likes, with the news of the job, and then goes back', async t => {
    const { goals, replies, job, asked } = setup(t, { profile: { likes: ['animals'] } });
    goals.addGoal('armor');
    assert.doesNotMatch(await job(30), OWN);
    replies.push(call('directTask', { objective: 'Feed the sheep' }));
    const count = asked.length, told = await job(15);
    assert.match(told, /Task done/);
    assert.match(told, OWN);
    assert.match(told, /animals to feed/);
    assert.equal(asked.length, count + 1, 'it costs no request of its own');
    assert.match(await job(5), /it is over: go on with your goals/);
    assert.doesNotMatch(await job(30), OWN, 'the next one takes another stretch');
    assert.equal(goals.active().length, 1);
});

test('a turn that goes on for long is brought up once', async t => {
    const { goals, replies, job, pass, asked } = setup(t);
    goals.addGoal('armor');
    replies.push(call('directTask', { objective: 'Fish' }));
    await job(41);
    await pass(30 * 60);
    assert.equal(asked.filter(text => /Bring what you are at to an end/.test(text)).length, 1);
});

test('there is none with a person waiting, at night, hurt, hungry or hunted, for a helper, without a goal, or switched off', async t => {
    const none = {
        'a goal a person set': ({ goals }) => { goals.getGoal('armor').asker = 'Sam'; },
        'someone just spoke': async ({ agent }) => { await offerMessage(agent, 'Sam', 'hm'); },
        night: ({ bot }) => { bot.time.timeOfDay = 14000; },
        hurt: ({ bot }) => { bot.health = 8; },
        hungry: ({ bot }) => { bot.food = 6; },
        hunted: ({ bot }) => { bot.entities = { 1: { id: 1, name: 'zombie', type: 'hostile', position: new Vec3(5, 64, 0) } }; },
        'no goal': ({ goals }) => { goals.removeGoal('armor'); },
    };
    for (const [why, make] of Object.entries(none)) {
        await t.test(why, async t => {
            const now = setup(t);
            now.goals.addGoal('armor');
            await now.job(39);
            await make(now);
            assert.doesNotMatch(await now.job(2), OWN);
        });
    }
    for (const [why, options] of [['a helper', { mode: 'helper' }], ['off', { minutes: 0 }]]) await t.test(why, async t => {
        const { goals, job } = setup(t, options);
        goals.addGoal('armor');
        assert.doesNotMatch(await job(60), OWN);
    });
});

test('a job a person gave is not followed by it, and a goal set for someone who has left holds nothing up', async t => {
    const { goals, bot, job } = setup(t);
    goals.addGoal('armor').asker = 'Sam';
    delete bot.players.Sam;
    assert.doesNotMatch(await job(41, { source: 'Sam' }), OWN);
    assert.match(await job(1), OWN);
});

test('a goal given from the page holds it up for an hour, since nobody sees whether its user is still there', async t => {
    const { agent, goals, job } = setup(t);
    await offerMessage(agent, 'ADMIN', 'Get us diamond armor');
    goals.addGoal('armor').asker = 'ADMIN';
    assert.doesNotMatch(await job(45), OWN);
    assert.match(await job(20), OWN);
});

test('a goal the Brain sets while it answers a person is theirs, and one of its own is not', async t => {
    const { system, goals, replies } = setup(t);
    replies.push(call('addGoal', { name: 'house' }));
    await system.handleMessage('Sam', 'build me a house');
    // The end of a job for Sam is told as his, and is no word of his.
    await system.apply(call('addGoal', { name: 'garden' }), 'Sam');
    assert.deepEqual([goals.getGoal('house').asker, goals.getGoal('garden').asker], ['Sam', undefined]);
});

test('likes take half of the ideas, a different one each time; without them everyone is given the same', t => {
    const { agent } = setup(t);
    answer(agent, DIARY, { ideas: () => [] });
    const given = new Map(), now = { agent, players: [], bots: [], idea: null };
    const first = someIdeas(now, given, 4, { likes: ['cooking', 'mining', 'purple things'] });
    assert.match(first[0], /Cook/);
    assert.match(first[1], /cave/);
    assert.ok(!first.some(line => /never been/.test(line)));
    t.mock.timers.tick(1000);
    assert.match(someIdeas(now, given, 4, { likes: ['cooking', 'mining', 'purple things'] }).join('\n'), /purple things/);
    assert.match(someIdeas(now, new Map(), 4).join('\n'), /never been/);
    assert.deepEqual(someIdeas({ ...now, idea: 'a tower' }, new Map(), 4, { likes: ['fishing'], ownOnly: true }), ['You once thought: "a tower"', 'Go fishing where there is water.']);
});
