// SPDX-License-Identifier: CC0-1.0
// What a companion does with free time: after a while with nothing asked of it the Brain is given a few things it might
// like to do, less often while nothing comes of it, and never after a player's stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { SAVED_PLACES } from '../../src/agent/points.js';
import { WORLD_MEMORY } from '../../src/agent/memory/points.js';
import { PEOPLE } from '../../src/agent/people/points.js';
import { createPeople } from '../../src/agent/people/book.js';
import { DIARY } from '../../src/agent/diary/points.js';
import { createDiary } from '../../src/agent/diary/book.js';
import { offerMessage } from '../../src/agent/turn/message.js';
import { installWishes } from '../../src/agent/wishes/install.js';
import { Traces } from '../../src/agent/training/traces.js';
import { setSettings } from '../../src/agent/settings.js';
import convoManager from '../../src/agent/conversation.js';
import { answer } from '../helpers/slots.js';

const call = (name, args = {}) => ({ id: `${name}-call`, name, arguments: args });
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

function setup(t, { mode = 'companion', profile = {}, brain = true, online = ['Sam'], near = [], bots = [] } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 12) });
    setSettings({ agent_max_steps: 8, max_messages: 100 });
    convoManager.updateAgents(bots.map(name => ({ name, in_game: true })));
    t.after(() => convoManager.updateAgents([]));
    const asked = [], replies = [];
    const player = (name, x) => ({ type: 'player', username: name, position: new Vec3(x, 64, 0) });
    const bot = Object.assign(new EventEmitter(), { username: 'Andy', entity: player('Andy', 0), entities: Object.fromEntries(near.map((name, i) => [i, player(name, 4 + i)])),
        players: Object.fromEntries(['Andy', ...online, ...bots].map(name => [name, { username: name }])), inventory: { items: () => [] }, game: { dimension: 'overworld' } });
    const agent = { name: 'Andy', bot, blocked_actions: [], idle: true, isIdle: () => agent.idle, actions: { stop: () => Promise.resolve() },
        history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, routeResponse: () => Promise.resolve(),
        prompter: { use_brain: brain, profile: { use_rp_agent: false, ...profile }, selectTaskModel: () => null, requestTools: () => new Promise(() => {}),
            handleRequest: (_role, messages) => { asked.push(messages.at(-1).content); return Promise.resolve(['', [replies.shift() ?? call('wait')]]); } } };
    const system = agent.agentSystem = new AgentSystem(agent);
    system.onSpawn();
    const handle = installWishes(agent, { config: { wishes: true, agent_mode: mode } });
    const pass = async seconds => { for (let i = 0; i < seconds; i += 5) { t.mock.timers.tick(5000); system.tick(); await settle(); } };
    return { agent, bot, system, asked, replies, handle, pass };
}

test('free for two minutes, the bot is asked what it would like, then less and less often', async t => {
    const { asked, pass } = setup(t);
    await pass(110);
    assert.equal(asked.length, 0);
    await pass(20);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /Nobody has asked anything of you/);
    assert.match(asked[0], /how things stand/i, 'needs come first');
    await pass(4 * 60 - 30);
    assert.equal(asked.length, 1);
    await pass(60);
    assert.equal(asked.length, 2);
    await pass(3600 * 3);
    assert.ok(asked.length <= 2 + 3 * 3 + 2, `at most every twenty minutes: ${asked.length}`);
});

test('a trace names a wish as what woke the Brain', async t => {
    const { asked, pass } = setup(t);
    await pass(130);
    assert.deepEqual(new Traces({}).context('brain', [{ role: 'user', content: asked[0] }]), { wake: 'wish' });
});

test('a wish acted on makes the next one come as soon as the first', async t => {
    const { system, asked, replies, pass } = setup(t);
    replies.push(call('wait'), call('directTask', { objective: 'Look over the next hill' }));
    await pass(130 + 250);
    assert.equal(asked.length, 2);
    assert.equal(system.currentDirective.source, 'system', 'its own idea, for whoever asks who is behind it');
    await pass(600);
    assert.equal(asked.filter(text => text.includes('Nobody has asked')).length, 2, 'a job under way is left alone');
    system.cancelTask(); system.activeTask = null;
    await pass(130);
    assert.equal(asked.filter(text => text.includes('Nobody has asked')).length, 3);
});

test('what the bot does by itself puts a wish off no longer than it takes', async t => {
    const { agent, asked, pass } = setup(t);
    await pass(100);
    Object.assign(agent, { idle: false });
    agent.actions.currentActionLabel = 'mode:self_defense';
    await pass(60);
    assert.equal(asked.length, 0, 'in the middle of a fight');
    Object.assign(agent, { idle: true });
    agent.actions.currentActionLabel = '';
    await pass(10);
    assert.equal(asked.length, 1);
});

test('nothing is wished for while the bot is stopped, busy, after a goal, or talking', async t => {
    const { agent, system, asked, pass } = setup(t);
    system.hold();
    await pass(1200);
    assert.equal(asked.length, 0, 'a player stopped it');
    system.held = false;
    agent.idle = false;
    await pass(600);
    assert.equal(asked.length, 0, 'it follows someone, say');
    agent.idle = true;
    system.brain.goals.addGoal('armor');
    await pass(29);
    assert.ok(!asked.some(text => text.includes('Nobody has asked')));
    await pass(600);
    assert.ok(!asked.some(text => text.includes('Nobody has asked')), 'a goal is brought up in its own way');
    system.brain.goals.removeGoal('armor');
    const before = asked.length;
    for (let i = 0; i < 10; i++) { await offerMessage(agent, 'Sam', 'hm'); await pass(60); }
    assert.equal(asked.length, before, 'Sam keeps talking to it');
});

test('with nobody on the server it hardly stirs, and other bots are no people', async t => {
    const { asked, pass } = setup(t, { online: [], bots: ['Max'] });
    await pass(29 * 60);
    assert.equal(asked.length, 0);
    await pass(120);
    assert.equal(asked.length, 1);
});

test('its Brain hears that free time comes, unless nobody is there to start it', t => {
    for (const [initiative, online, comes] of [['normal', [], true], ['low', ['Sam'], true], ['low', [], false]]) {
        t.mock.timers.reset();
        const { system } = setup(t, { profile: { initiative }, online });
        assert.match(system.nothingUnderWay(), comes ? /until someone speaks to you or you have been idle for a while\.$/ : /until someone speaks to you\.$/);
    }
});

test('its profile says how much it starts by itself', async t => {
    const eager = setup(t, { profile: { initiative: 'high' } });
    await eager.pass(60);
    assert.equal(eager.asked.length, 1);
    t.mock.timers.reset();
    const slow = setup(t, { profile: { initiative: 'low' }, online: [] });
    await slow.pass(3600 * 3);
    assert.equal(slow.asked.length, 0, 'and alone, not at all');
    t.mock.timers.reset();
    assert.throws(() => setup(t, { profile: { initiative: 'wild' } }), /initiative.*low, normal, high/);
});

test('what it is given to choose from comes from what it knows', async t => {
    const { agent, system, asked, pass } = setup(t, { near: ['Sam', 'Max'], bots: ['Max'] });
    let day = Date.UTC(2026, 0, 1);
    const people = createPeople({ now: () => day });
    for (let i = 0; i < 12; i++) { people.met('Sam'); day += 86_400_000; }
    const diary = createDiary({ world: 'w' });
    diary.add({ text: 'x', weight: 3 }); diary.write({ text: 'A day.', idea: 'Build a lantern dock.' });
    answer(agent, PEOPLE, people);
    answer(agent, DIARY, diary);
    answer(agent, WORLD_MEMORY, { placesNear: () => [{ name: 'home', kind: 'named', distance: 3 }, { name: 'the mine', kind: 'told', distance: 300, min: { x: 300, y: 64, z: 0 } }] });
    answer(agent, SAVED_PLACES, { recallPlace: () => null });
    system.lastDirective = { objective: 'Find a saddle', source: 'system', outcome: 'blocked' };
    await pass(130);
    const first = asked[0];
    assert.match(first, /Sam is here, a friend/);
    assert.match(first, /stay near Sam/i);
    assert.equal(first.match(/^- /gm).length, 4, 'a few at a time');
    await pass(3600 * 2);
    const all = asked.join('\n');
    for (const each of [/lantern dock/, /told of "the mine", 300 blocks/, /no home/, /Find a saddle/, /Max is near/, /never been/]) assert.match(all, each);
    assert.deepEqual(diary.ideas(), [], 'an idea it passed over twice is let go');
});

test('a helper, and a bot without a Brain, wish for nothing', async t => {
    const helper = setup(t, { mode: 'helper' });
    await helper.pass(1200);
    assert.equal(helper.asked.length, 0);
    t.mock.timers.reset();
    const single = setup(t, { brain: false });
    await single.pass(1200);
    assert.equal(single.asked.length, 0);
});
