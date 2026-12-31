// SPDX-License-Identifier: CC0-1.0
// The diary on an agent: what is written down of its day, when a model is asked to write it up, and what of it is told
// to whoever talks or decides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { ask, kernelOf, run } from '../../src/agent/framework/index.js';
import { SITUATION } from '../../src/models/points.js';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { OUT_OF_IDEAS } from '../../src/agent/user_messages.js';
import { brainToolsOf } from '../../src/agent/agents/brain.js';
import { offerMessage, sayReply } from '../../src/agent/turn/message.js';
import { WORLD_MEMORY } from '../../src/agent/memory/points.js';
import { PEOPLE } from '../../src/agent/people/points.js';
import { createPeople } from '../../src/agent/people/book.js';
import { DIARY } from '../../src/agent/diary/points.js';
import { installDiary } from '../../src/agent/diary/install.js';
import { setSettings } from '../../src/agent/settings.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';

const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const written = more => JSON.stringify({ entry: 'Sam and I made armor.', salience: 4, people: [{ name: 'Sam', treated: 2, note: 'Likes copper.' }], idea: 'Build an armor stand.', ...more });

function setup(t, { reply = () => Promise.resolve(written()), dir = tempDir('diary-'), mode = 'companion', world = '77' } = {}) {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 12) });
    t.mock.method(console, 'warn', () => {});
    setSettings({ agent_max_steps: 8 });
    const bot = Object.assign(new EventEmitter(), { username: 'Andy', worldIdentity: world, entity: { type: 'player', username: 'Andy', position: new Vec3(10, 64, 10) }, entities: {},
        players: { Sam: { username: 'Sam' } }, game: { dimension: 'overworld' }, time: { day: 3, timeOfDay: 1000 }, inventory: { items: () => [] } });
    const asked = [];
    const agent = { name: 'Andy', bot, blocked_actions: [], actions: { stop: () => Promise.resolve() }, history: { add: () => Promise.resolve(), save: () => Promise.resolve() },
        prompter: { use_brain: true, profile: {}, promptAside: (role, instructions, text) => { asked.push({ role, text }); return reply(); } } };
    const system = agent.agentSystem = new AgentSystem(agent);
    const people = createPeople();
    answer(agent, PEOPLE, people);
    installDiary(agent, { dir, config: { diary: true, agent_mode: mode } });
    const diary = ask(agent, DIARY);
    const end = (outcome, objective, source = 'Sam', result = {}) => { system.setDirective({ id: objective, objective, source }); system.lastDirective = { id: objective, objective, source, outcome, result }; system.setDirective(null); };
    return { agent, bot, system, people, diary, asked, dir, end, told: (role = 'brain') => run(agent, SITUATION, () => [], role).join('\n'),
        pass: async seconds => { t.mock.timers.tick(seconds * 1000); await settle(); }, dawn: async () => { bot.time.day++; t.mock.timers.tick(10_000); await settle(); } };
}

test('jobs, goals and deaths of the day are written down as they happen, and told', async t => {
    const { agent, bot, system, end, told } = setup(t);
    end('done', 'Get 10 logs');
    end('blocked', 'Find a saddle', 'system', { chat_response: 'I found no dungeon.' });
    end('stopped', 'Dig a hole');
    system.brain.goals.addGoal('armor');
    system.brain.goals.complete('armor', bot);
    bot.emit('messagestr', 'Andy was slain by Zombie', 'system', { translate: 'death.attack.mob' });
    const text = told();
    assert.match(text, /Today so far:/);
    assert.match(text, /- You finished for Sam: Get 10 logs/);
    assert.match(text, /- You could not finish: Find a saddle \(I found no dungeon\.\)/);
    assert.match(text, /- You reached your goal: armor/);
    assert.match(text, /- You died: "Andy was slain by Zombie"/);
    assert.doesNotMatch(text, /Dig a hole/);
    assert.equal(told('task'), '');
    await offerMessage(agent, 'Sam', 'hi');
    assert.doesNotMatch(told(), /"hi"/, 'talk is in the conversation already');
});

test('a death the server says nothing of is written down too, and one it tells of only once', async t => {
    const { bot, diary, pass } = setup(t);
    bot.emit('death');
    bot.emit('messagestr', 'Andy fell from a high place', 'system', { translate: 'death.fell.accident.generic' });
    await pass(10);
    assert.deepEqual(diary.today().map(fact => fact.text), ['You died: "Andy fell from a high place"']);
    bot.emit('death');
    await pass(10);
    assert.deepEqual(diary.today().map(fact => fact.text).slice(1), ['You died']);
    diary.close();
    bot.emit('messagestr', 'Andy drowned', 'system', { translate: 'death.attack.drown' });
    bot.emit('death');
    await pass(10);
    assert.deepEqual(diary.today().map(fact => fact.text), ['You died: "Andy drowned"'], 'told first, as Bedrock Edition does');
});

test('at the next dawn the day is written up once, with what was said, and people are remembered by it', async t => {
    const { agent, diary, people, asked, end, told, dawn } = setup(t);
    people.met('Sam');
    end('done', 'Make armor');
    await offerMessage(agent, 'Sam', 'you are the best');
    await sayReply(agent, () => Promise.resolve('chat'), 'Sam', 'Thanks!');
    await dawn();
    assert.equal(asked.length, 0, 'one small job and a new face make no entry');
    end('done', 'Give Sam the armor');
    await dawn();
    assert.equal(asked.length, 1);
    assert.equal(asked[0].role, 'diary');
    assert.match(asked[0].text, /Make armor[^]*Sam: "you are the best"[^]*You: "Thanks!"/);
    assert.equal(diary.search('armor')[0].text, 'Sam and I made armor.');
    assert.match(people.about('Sam'), /Likes copper/);
    assert.equal(people.get('Sam').deeds[0].value, 2);
    assert.match(told(), /From your diary:\n- yesterday, with Sam: Sam and I made armor\./, 'by the days of the game, as people in it count');
    assert.doesNotMatch(told(), /Today so far/);
    await dawn();
    assert.equal(asked.length, 1, 'a day with nothing in it costs nothing');
});

test('what people did before the first thing worth noting is part of the day too', async t => {
    const { people, diary, asked, end, dawn, pass } = setup(t);
    people.did('Sam', 'gift', { what: 'bread', count: 3 });
    await pass(60);
    for (const job of ['a', 'b', 'c']) end('done', job, 'system');
    await dawn();
    assert.match(asked[0].text, /Sam: Gave you 3 bread/);
    assert.match(asked[0].text, /You met Sam for the first time/);
    assert.deepEqual(diary.search('')[0].people, ['Sam'], 'who gave something had a part in it');
    for (const job of ['d', 'e', 'f']) end('done', job);
    await dawn();
    assert.doesNotMatch(asked[1].text, /bread|first time/, 'and of no day after it');
});

test('a gift is of the day it was given on, however many of them one day of the calendar holds', async t => {
    const { people, asked, end, dawn } = setup(t);
    people.did('Sam', 'gift', { what: 'bread', count: 3 });
    for (const job of ['a', 'b']) end('done', job);
    await dawn();
    people.did('Sam', 'gift', { what: 'apple', count: 1 });
    people.did('Sam', 'gift', { what: 'apple', count: 1 });
    for (const job of ['c', 'd']) end('done', job);
    await dawn();
    assert.match(asked[0].text, /- Sam: Gave you 3 bread$/m);
    assert.match(asked[1].text, /- Sam: Gave you 2 apple$/m);
});

test('a job with nothing left to try is written down with what stopped it, not with its stock words', t => {
    const { diary, end } = setup(t);
    end('blocked', 'Find iron', 'system', { chat_response: OUT_OF_IDEAS.unfinished, blocker: 'No iron_ore within 60 blocks:\nit is all forest here.', blocked: true });
    end('blocked', 'Find coal', 'system', { chat_response: OUT_OF_IDEAS.unfinished, blocked: true });
    end('blocked', 'Find gold', 'system', { chat_response: 'I found no cave.', blocker: 'Path not found.', blocked: true });
    end('blocked', 'Find clay', 'system', { chat_response: OUT_OF_IDEAS.repeat, blocker: 'x'.repeat(2000), blocked: true });
    const texts = diary.today().map(entry => entry.text);
    assert.deepEqual(texts.slice(0, 3), [
        'You could not finish: Find iron (No iron_ore within 60 blocks: it is all forest here.)',
        `You could not finish: Find coal (${OUT_OF_IDEAS.unfinished})`,
        'You could not finish: Find gold (I found no cave.)',
    ]);
    assert.ok(texts[3].length < 400, 'a long report is cut');
});

test('short orders carried out are no part of the day, and one that failed is told with its reason', async t => {
    const { diary, end, asked, dawn, system } = setup(t);
    const short = (outcome, objective, result = {}) => { system.setDirective({ id: objective, objective, source: 'Sam', steps: [] }); system.lastDirective = { id: objective, objective, source: 'Sam', steps: [], outcome, result }; system.setDirective(null); };
    for (let i = 0; i < 5; i++) short('done', `Go to Sam ${i}`);
    assert.deepEqual(diary.today(), []);
    short('blocked', 'Follow Sam', { reason: 'Sam is nowhere to be seen.' });
    assert.equal(diary.today()[0].text, 'You could not finish for Sam: Follow Sam (Sam is nowhere to be seen.)');
    end('done', 'a'); end('done', 'b');
    await dawn();
    assert.equal(asked.length, 0, 'it hardly counts');
});

test('what happens just after dawn belongs to the new day, also before the bot has looked at the clock', async t => {
    const { bot, asked, end, told, pass } = setup(t);
    for (const job of ['a', 'b', 'c']) end('done', job);
    bot.time.day++;
    end('done', 'd');
    await pass(1);
    assert.equal(asked.length, 1);
    assert.doesNotMatch(asked[0].text, /finished for Sam: d/);
    assert.match(told(), /- yesterday, with Sam[^]*Today so far:\n- You finished for Sam: d/);
});

test('people met and what they gave make a day worth an entry, with little else in it', async t => {
    const { people, asked, end, dawn } = setup(t);
    end('done', 'Follow Sam');
    people.met('Rosa');
    await dawn();
    assert.equal(asked.length, 0);
    people.did('Sam', 'gift', { what: 'bread', count: 3 });
    await dawn();
    assert.equal(asked.length, 1);
    end('done', 'Follow Sam');
    await dawn();
    assert.equal(asked.length, 1, 'they count for that day alone');
});

test('a day that could not be written up is tried again later, with what came since', async t => {
    let fail = true;
    const { asked, diary, end, dawn, pass } = setup(t, { reply: () => (fail ? Promise.reject(new Error('timeout')) : Promise.resolve(written())) });
    for (const job of ['a', 'b', 'c']) end('done', job);
    await dawn();
    await pass(60);
    assert.equal(asked.length, 1, 'not at once');
    fail = false;
    end('done', 'd');
    await pass(10 * 60);
    assert.equal(asked.length, 2);
    assert.match(asked[1].text, /finished for Sam: a[^]*finished for Sam: d/);
    assert.equal(diary.search('').length, 1);
});

test('an answer that is no entry is let go of', async t => {
    const { asked, diary, end, dawn, pass } = setup(t, { reply: () => Promise.resolve('I would rather not.') });
    for (const job of ['a', 'b', 'c']) end('done', job);
    await dawn();
    await pass(3600);
    assert.equal(asked.length, 1);
    assert.deepEqual(diary.search(''), []);
});

test('an entry keeps the place by the name the bot knows it by, and the Brain can look it up', async t => {
    const { agent, bot, end, dawn } = setup(t);
    answer(agent, WORLD_MEMORY, { placeAt: pos => (pos.x === 10 ? { name: 'home' } : null), placesNear: () => [{ name: 'Sam\'s mine', distance: 12, kind: 'named' }, { name: 'fort', distance: 1, kind: 'told' }] });
    bot.entity.position = new Vec3(200, 12, 10);
    for (const job of ['a', 'b', 'c']) end('done', job);
    await dawn();
    bot.entity.position = new Vec3(10, 64, 10);
    const tool = brainToolsOf(agent).find(({ function: { name } }) => name === 'readDiary');
    const text = tool.perform(agent, { about: 'armor' });
    assert.match(text, /yesterday, with Sam, near Sam's mine \(200, 12, 10, 197 blocks east\): Sam and I made armor\./);
    assert.match(tool.perform(agent, { about: 'dragon' }), /nothing.*dragon/i);
    bot.game.dimension = 'the_nether';
    assert.match(tool.perform(agent, {}), /near Sam's mine \(200, 12, 10 in the overworld\)/);
});

test('being where something happened, or with someone it happened with, brings it to mind', async t => {
    const { bot, end, dawn, told, diary } = setup(t, { reply: () => Promise.resolve(written({ entry: 'Fell into the ravine.', people: [] })) });
    bot.entity.position = new Vec3(500, 30, 500);
    for (const job of ['a', 'b', 'c']) end('done', job, 'system');
    await dawn();
    bot.entity.position = new Vec3(10, 64, 10);
    for (let i = 0; i < 3; i++) { for (const job of ['d', 'e', 'f']) diary.add({ text: job, weight: 1 }); diary.write({ text: `Quiet day ${i}.` }); }
    assert.doesNotMatch(told(), /ravine/);
    bot.entity.position = new Vec3(490, 31, 505);
    assert.match(told(), /Fell into the ravine/);
});

test('each world has a diary of its own, and the Nether is in the same one', async t => {
    const dir = tempDir('diary-');
    const { agent, bot, diary } = setup(t, { dir });
    diary.add({ text: 'x', weight: 3 });
    diary.write({ text: 'In the first world.' });
    bot.game.dimension = 'the_nether';
    bot.emit('spawn');
    assert.equal(ask(agent, DIARY).search('first').length, 1);
    bot.worldIdentity = '88';
    bot.game.dimension = 'overworld';
    bot.emit('spawn');
    assert.equal(ask(agent, DIARY).search('first').length, 0);
    await kernelOf(agent).end();
    bot.worldIdentity = '77';
    assert.equal(setup(t, { dir }).diary.search('first').length, 1, 'saved as the bot left that world');
});

test('a day the bot leaves while it is being written up is not lost', async t => {
    const dir = tempDir('diary-');
    const { agent, end, dawn } = setup(t, { dir, reply: () => new Promise(() => {}) });
    for (const job of ['a', 'b', 'c']) end('done', job);
    await dawn();
    await kernelOf(agent).end();
    assert.equal(setup(t, { dir }).diary.today().length, 3);
});

test('an answer that comes after the bot has left changes nothing any more', async t => {
    const dir = tempDir('diary-');
    let answerLate;
    const { agent, diary, people, end, dawn } = setup(t, { dir, reply: () => new Promise((resolve, reject) => { answerLate = { resolve, reject }; }) });
    for (const job of ['a', 'b', 'c']) end('done', job);
    await dawn();
    await kernelOf(agent).end();
    answerLate.resolve(written());
    await settle();
    diary.save();
    const again = setup(t, { dir }).diary;
    assert.deepEqual([again.today().length, again.search('').length], [3, 0], 'the day is there once, still to be written up');
    assert.equal(people.get('Sam')?.notes.length ?? 0, 0);
});

test('days are the game\'s while the bot plays on, and real ones once it has been away', async t => {
    const { bot, end, dawn, told } = setup(t);
    for (const job of ['a', 'b', 'c']) end('done', job);
    await dawn();
    bot.time.day += 3;
    assert.match(told(), /- 4 days of the game ago, with Sam/);
    bot.time.day = 0;
    assert.match(told(), /- earlier today, with Sam/, 'a clock set back says nothing');
    const later = Date.now() + 5 * 86_400_000;
    t.mock.method(Date, 'now', () => later);
    assert.match(told(), /- 5 days ago, with Sam/);
});

test('a helper keeps no diary', t => assert.equal(setup(t, { mode: 'helper' }).diary, null));

test('a diary that is closed while the bot plays goes on with the same day when it is opened again', t => {
    const { agent, dir, end, told } = setup(t);
    end('done', 'Get 10 logs');
    kernelOf(agent).remove('diary');
    assert.equal(told(), '');
    installDiary(agent, { dir, config: { diary: true, agent_mode: 'companion' } });
    assert.match(told(), /You finished for Sam: Get 10 logs/);
});

test('an answer that comes after the diary was closed changes nothing, and the day is still to be written', async t => {
    let answer;
    const { agent, dir, asked, dawn, end } = setup(t, { reply: () => new Promise(resolve => { answer = resolve; }) });
    end('done', 'Get 10 logs');
    end('done', 'Make armor');
    end('done', 'Build a wall');
    await dawn();
    assert.equal(asked.length, 1);
    kernelOf(agent).remove('diary');
    answer(written());
    await settle();
    installDiary(agent, { dir, config: { diary: true, agent_mode: 'companion' } });
    assert.deepEqual(ask(agent, DIARY).latest(1), []);
    assert.deepEqual(ask(agent, DIARY).today().map(fact => fact.text), ['You finished for Sam: Get 10 logs', 'You finished for Sam: Make armor', 'You finished for Sam: Build a wall']);
});
