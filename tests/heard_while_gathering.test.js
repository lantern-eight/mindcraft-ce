// SPDX-License-Identifier: CC0-1.0
// An action that takes many of something, one after another, ends early between two of them when a person speaks to a bot
// without a Brain: what it has so far is its result, and the model reads what was said before it goes on or does something else.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { agentAtWork, call, until } from './helpers/brain_at_work.js';
import { fixtureWorld } from './helpers/fixture_world.js';
import { diggingBot, loadGameData } from './helpers/digging_bot.js';
import { dies } from './helpers/deaths.js';
import { ActionManager } from '../src/agent/action_runtime.js';
import { collectBlocks } from '../src/agent/library/mining.js';
import { collectBlock } from '../src/agent/library/skills.js';
import convoManager from '../src/agent/conversation.js';

/** A bot on a stone floor whose digs put cobblestone in its bag. `onDig(n)` is called with how many it has dug. */
function miner({ onDig = () => {}, position } = {}) {
    loadGameData();
    const world = fixtureWorld({ min: [-4, -4, -4], max: [8, 8, 8] });
    world.fill('stone', [-4, -1, -4], [8, 0, 8]);
    const bot = diggingBot(world, { items: ['stone_pickaxe'], onGoto: () => Promise.resolve(), position });
    const { dig } = bot, held = bot.inventory.items();
    let cobblestone = 0;
    bot.dig = async block => { await dig(block); cobblestone++; onDig(bot.dug.length); };
    bot.inventory.items = () => [...held, ...(cobblestone ? [{ name: 'cobblestone', type: bot.registry.itemsByName.cobblestone.id, count: cobblestone, slot: 9 }] : [])];
    bot.digTime = () => 50;
    bot.heldItem = held[0];
    return bot;
}

/** An agent at work with that bot and its real actions. `said`: what it says, `tell(words, who)` speaks to it. */
function atWork(t, replies, { mode = 'native', bot, settings } = {}) {
    const work = agentAtWork(t, { mode, replies: Array.isArray(replies) ? { conversation: replies } : replies, settings });
    const said = [];
    Object.assign(work.agent, { bot: Object.assign(bot, { modes: work.agent.bot.modes, chat() {} }), clearBotLogs() { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt() { bot.interrupt_code = true; }, routeResponse: async (_to, words) => { said.push(words); return 'chat'; } });
    Object.assign(bot.modes, { exists: () => false, isOn: () => false, pause() {}, unpause() {} });
    work.agent.actions = new ActionManager(work.agent);
    return { ...work, said, tell: (words, who = 'Steve') => work.agent.handleMessage(who, words),
        results: n => work.asked[n].messages.filter(turn => turn.role === 'tool').map(turn => turn.content) };
}
const stone = num => call('collectBlocks', { type: 'stone', num }, `stone-${num}`);

test('a person ends it between two blocks, with what it has so far, and it goes on from there', async t => {
    let work;
    const more = [];
    const bot = miner({ onDig: n => { if (n === 2) more.push(work.tell('How is it going?')); } });
    work = atWork(t, [['', [stone(5)]], ['Two so far.', [stone(3)]], ['All done.', []]], { bot });
    await work.tell('Get five stone.');
    await Promise.all(more);
    assert.match(work.results(1)[0], /^\[partial: spoken_to\] Broke 2\/5 stone; acquired 2 cobblestone\. Stopped there because someone spoke to you; 3 are left\.$/);
    assert.match(work.asked[1].messages.at(-1).content, /^Steve: How is it going\?/, 'and what they said comes after it');
    assert.match(work.results(2)[1], /^Broke 3\/3 stone; acquired 3 cobblestone\.$/);
    assert.equal(bot.dug.length, 5);
    assert.deepEqual(work.said, ['Two so far.', 'All done.'], 'and nothing of a failure');
});

test('a change of plan is taken up at once, and the calls after it wait', async t => {
    let work;
    const more = [];
    const bot = miner({ onDig: n => { if (n === 3) more.push(work.tell('Forget the stone, stay with me.')); } });
    work = atWork(t, [['', [stone(20), call('moveAway', { distance: 5 })]], ['Sure.', [call('stay', { type: 0 })]], ['Here I am.', []]], { bot });
    await work.tell('Get twenty stone.');
    await Promise.all(more);
    assert.equal(bot.dug.length, 3);
    assert.match(work.results(1)[1], /^\[blocked: spoken_to\] This call was NOT executed/);
    assert.deepEqual(work.said, ['Sure.', 'Here I am.']);
});

test('another bot, and the system, do not end it', async t => {
    t.mock.method(convoManager, 'isOtherAgent', name => name === 'Buddy');
    let work;
    const more = [];
    const bot = miner({ onDig: n => { if (n === 1) more.push(work.tell('How many have you?', 'Buddy'), work.tell('A wolf bit you.', 'system')); } });
    work = atWork(t, [['', [stone(4)]], ['Four.', []]], { bot });
    await work.tell('Get four stone.');
    await Promise.all(more);
    assert.match(work.results(1)[0], /^Broke 4\/4 stone/);
});

test('people who never stop talking still get their stone, one block a call at the least', async t => {
    let work;
    const more = [];
    const bot = miner({ onDig: n => { more.push(work.tell(`Line ${n}`)); } });
    work = atWork(t, [], { bot, settings: { max_commands: -1, agent_max_steps: 20 } });
    work.agent.prompter.promptTools = async messages => {
        work.asked.push({ messages: [...messages] });
        const left = 6 - bot.dug.length;
        if (left && work.asked.length < 12) more.push(work.tell('Hurry!')); // said while the model thinks, so there from the call's start
        return left && work.asked.length < 12 ? ['', [stone(6)]] : ['Done.', []];
    };
    await work.tell('Get six stone.');
    await Promise.all(more);
    assert.equal(bot.dug.length, 6, 'the same call over and over is not taken for one that gets nowhere');
    assert.ok(work.asked.length < 12);
});

test('with a Brain the Task mines on, as the Brain hears for itself', async t => {
    let work;
    const more = [];
    const bot = miner({ onDig: n => { if (n === 1) more.push(work.tell('How is it going?')); } });
    work = atWork(t, { brain: [['', [call('directTask', { objective: 'Get four stone.', tools: ['collectBlocks'] })]], ['Fine.', []]],
        task: [['', [stone(4)]]] }, { mode: 'brain', bot });
    await work.tell('Get four stone.');
    await Promise.all(more);
    await until(() => bot.dug.length === 4 && !work.agent.agentSystem.currentDirective, 5000);
    assert.equal(bot.dug.length, 4);
    assert.ok(work.turns.some(turn => /^collectBlocks: Broke 4\/4 stone/.test(turn.content)), work.turns.map(turn => turn.content).join('\n'));
});

test('a stop still ends it as a stop', async t => {
    let work;
    const more = [];
    const bot = miner({ onDig: n => { if (n === 2) more.push(work.tell('stop')); } });
    work = atWork(t, [['', [stone(5)]]], { bot });
    await work.tell('Get five stone.');
    await Promise.all(more);
    assert.equal(work.asked.length, 1);
    assert.deepEqual(work.said, ['Stopped.']);
});

test('code the model wrote gets what it asked for', async t => {
    const bot = miner();
    const work = atWork(t, [], { bot });
    work.agent.agentSystem.hearing = { personUnread: true };
    assert.equal(await collectBlock(bot, 'stone', 3), true);
    assert.equal(bot.dug.length, 3);
});

test('it is asked on its feet only, never in water or in the air, and not once all is there', async () => {
    const bot = miner();
    const asked = [];
    const stones = [1, 2, 3, 4].map(x => bot.blockAt(new Vec3(x, 0, 1)));
    const where = [{ isInWater: true, onGround: false }, { isInWater: false, onGround: false }, { isInWater: false, onGround: true }];
    const run = num => collectBlocks(bot, 'stone', num, { find: accept => stones.filter(block => bot.blockAt(block.position).name === 'stone' && accept(block)),
        pickup: async () => { Object.assign(bot.entity, where[bot.dug.length - 1]); }, pause: () => { asked.push(bot.dug.length); return { text: 'of the test', code: 'told' }; } });
    const result = await run(4);
    assert.deepEqual(asked, [3]);
    assert.deepEqual([result.status, result.code, result.broken, result.requested, result.blocker], ['partial', 'told', 3, 4, '']);
    assert.equal((await run(1)).status, 'ok');
    assert.deepEqual(asked, [3]);
});

test('killing several of a kind ends between two of them as well', async t => {
    loadGameData();
    let work;
    const more = [];
    const bot = miner();
    const cows = [2, 3, 4].map(x => ({ id: x, type: 'animal', name: 'cow', height: 1.4, position: new Vec3(x, 1, 0) }));
    for (const cow of cows) bot.entities[cow.id] = cow;
    let killed = 0;
    Object.assign(bot, { nearestEntity: () => null, pvp: { stop() {}, attack(cow) {
        dies(cow); delete bot.entities[cow.id];
        if (++killed === 1) more.push(work.tell('How is it going?'));
    } } });
    work = atWork(t, [['', [call('attack', { type: 'cow', num: 3 })]], ['One so far.', [call('attack', { type: 'cow', num: 2 })]], ['All done.', []]], { bot });
    await work.tell('Hunt three cows.');
    await Promise.all(more);
    assert.match(work.results(1)[0], /^\[partial: spoken_to\] [^]*Killed 1 of the 3 cow asked for\. Stopped there because someone spoke to you; 2 are left\./);
    assert.match(work.results(2)[1], /Killed 2 of the 2 cow asked for\.\s*$/);
    assert.equal(killed, 3);
});
