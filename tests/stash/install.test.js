// SPDX-License-Identifier: CC0-1.0
// Storing valuables on an agent: when it goes to a chest and to which, what it leaves in the bag, and that with a player it
// asks instead.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadGameData } from '../helpers/game_data.js';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { withModes } from '../helpers/modes.js';
import { turnOf } from '../helpers/turn.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { carryOut } from '../../src/agent/commands/tool_call.js';
import { kernelFor, kernelOf, run } from '../../src/agent/framework/index.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { SITUATION } from '../../src/models/points.js';
import { OWN_CHESTS } from '../../src/agent/storage/points.js';
import { Facts } from '../../src/utils/facts.js';

await loadGameData();
const { installStash, limitsOf } = await import('../../src/agent/stash/install.js');

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) kernelOf(agent)?.remove('stash_valuables'); });

/** A bot at 0, 64, 0 with a bag, a job of its own, and chests that take what they are given. */
function agentIn(t, { bag = {}, chests = [], home = null, job = 'Mine the tunnel on', brain = true, wood = true, ...hands } = {}) {
    t.mock.method(console, 'log', () => {});
    const bot = walkerBot(fixtureWorld(), { position: [0.5, 64, 0.5] });
    const held = new Map(Object.entries(bag));
    const slots = () => { const all = new Array(46).fill(null); [...held].forEach(([name, count], i) => { all[9 + i] = { name, count }; }); return all; };
    Object.assign(bot, { health: 20, username: 'Bob', time: { timeOfDay: 1000 }, game: { ...bot.game, dimension: 'overworld' }, output: '', armorManager: null });
    Object.defineProperty(bot, 'inventory', { value: { get slots() { return slots(); }, items: () => slots().filter(Boolean), emptySlotCount: () => 36 - held.size } });
    const known = chests.map(chest => ({ name: 'chest', own: true, items: null, free: 27, ...chest })), walks = [], chat = [], called = [];
    const move = (name, count, chest) => {
        chest.items = { ...chest.items, [name]: (chest.items?.[name] ?? 0) + count };
        if (held.get(name) - count > 0) held.set(name, held.get(name) - count); else held.delete(name);
    };
    const near = () => known.find(chest => Math.hypot(chest.x - bot.entity.position.x, chest.y - bot.entity.position.y, chest.z - bot.entity.position.z) <= 16 && !chest.full);
    const agent = {
        name: 'Bob', bot, blocked_actions: [], prompter: { use_brain: brain, profile: {} }, memory_bank: new MemoryBank(),
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt() { bot.interrupt_code = true; },
        openChat: async text => { chat.push(text); }, handleMessage: turnOf(async (source, work) => work()),
        ...(brain ? { agentSystem: { events: new Facts(), currentDirective: job && { id: 'job 1', objective: job }, brain: { goals: { active: () => [] } } } } : {}),
    };
    if (home) agent.memory_bank.rememberPlace('home', ...home);
    agent.actions = new ActionManager(agent);
    agent.isIdle = () => !agent.actions.executing;
    withModes(agent);
    agents.push(agent);
    kernelFor(agent).provide(OWN_CHESTS, {
        list: () => known,
        put: async items => { const chest = near(); if (chest) for (const { name, count } of items) move(name, count, chest); return { status: chest ? 'ok' : 'none', text: '' }; },
        putAll: async keep => { const chest = near(); if (!chest) return { status: 'failed', text: 'No room.' }; for (const [name, count] of [...held]) if (keep[name] !== -1 && !/_pickaxe$/.test(name)) { const n = count - (keep[name] ?? 0); if (n > 0) move(name, n, chest); } return { status: 'ok', text: 'All put away.' }; },
        take: async (name, count) => { const chest = near(); held.set(name, (held.get(name) ?? 0) + count); delete chest.items[name]; },
        claim: pos => { known.find(chest => chest.x === pos.x && chest.z === pos.z).own = true; },
    }, 'storage');
    const stash = installStash(agent, { config: { stash_valuables: true }, hands: {
        goTo: async spot => { walks.push([spot.x, spot.y, spot.z]); bot.entity.position.set(spot.x, spot.y, spot.z); return true; },
        canHaveChest: () => wood,
        putDownChest: async () => { if (!wood) return null; const p = bot.entity.position.floored(); known.push({ x: p.x + 1, y: p.y, z: p.z, name: 'chest', own: false, items: {}, free: 27 }); return { x: p.x + 1, y: p.y, z: p.z }; },
        oreNear: () => false, hostileNear: () => false, playersNear: () => [], ...hands,
    } });
    const calls = (name, args = {}, work = () => {}) => carryOut(agent, { id: '1', name, arguments: args }, { by: 'task', stopped: () => false, perform: async call => { called.push(call.name); await work(); return { status: 'ok', text: 'Done.' }; } });
    const newJob = objective => { agent.agentSystem.currentDirective = { id: `job ${objective}`, objective }; };
    return { agent, bot, stash, held, known, walks, chat, called, calls, newJob };
}
const digs = ['goToXYZ', { x: 40, y: 64, z: 0 }];

test('off by its setting, and limits that are no numbers are as usual', t => {
    const { agent } = agentIn(t);
    kernelOf(agent).remove('stash_valuables');
    assert.equal(installStash(agent, { config: {} }), null);
    assert.deepEqual(limitsOf({ metals: 12, gems: 'many' }), { gems: 1, metals: 12, dusts: 10, trip: 48, apart: 100 });
});

test('diamonds go before the next walk: with no home and no chest it puts one down, and that is home', async t => {
    const { agent, held, known, calls, called } = agentIn(t, { bag: { diamond: 3, iron_pickaxe: 1, cobblestone: 64 } });
    const result = await calls(...digs);
    assert.equal(held.has('diamond'), false);
    assert.equal(known.length, 1);
    assert.equal(known[0].own, true);
    assert.deepEqual(agent.memory_bank.recallPlace('home'), [1, 64, 0]);
    assert.match(result.text, /^\[Before this: You put a chest down at 1, 64, 0 and saved the spot as "home"\. You put 3 diamonds away in your chest at home \(1, 64, 0\), with whatever else you need not carry\.\]\nDone\.$/);
    assert.deepEqual(called, ['goToXYZ'], 'and then the call is carried out');
});

test('far from home one camp is made, and a second find goes into it', async t => {
    const { bot, agent, known, held, walks, calls } = agentIn(t, { bag: { diamond: 2, cobblestone: 64 }, home: [300, 64, 0], chests: [{ x: 301, y: 64, z: 0 }] });
    const first = await calls(...digs);
    assert.match(first.text, /You put a chest down at 1, 64, 0 as a camp\. You put 2 diamonds away in your camp chest/);
    assert.equal(held.get('cobblestone'), 64, 'a camp takes the valuables alone');
    assert.deepEqual(agent.memory_bank.recallPlace('home'), [300, 64, 0], 'home stays where it was');
    bot.entity.position.set(40, 64, 0);
    held.set('diamond', 1);
    await calls('goToXYZ', { x: 80, y: 64, z: 0 });
    assert.equal(known.length, 2, 'no second camp');
    assert.equal(known[1].items.diamond, 3);
    assert.deepEqual(walks, [[1, 64, 0]], 'the next call walks from there');
});

test('the chest of a bot it plays with is used and named as that bot\'s, and makes no home', async t => {
    const { agent, known, calls } = agentIn(t, { bag: { diamond: 2 }, chests: [{ x: 6, y: 64, z: 0, own: false, by: 'Cora' }] });
    const result = await calls(...digs);
    assert.match(result.text, /You put 2 diamonds away in Cora's chest at 6, 64, 0\./);
    assert.equal(known.length, 1);
    assert.equal(agent.memory_bank.recallPlace('home'), undefined);
});

test('near home it walks back, empties the bag, and returns to its digging', async t => {
    const { held, walks, known, calls } = agentIn(t, { bag: { diamond: 1, gravel: 40, iron_pickaxe: 1 }, home: [40, 64, 0], chests: [{ x: 41, y: 64, z: 0 }] });
    await calls('collectBlocks', { type: 'stone', num: 4 });
    assert.deepEqual([...held.keys()], ['iron_pickaxe']);
    assert.deepEqual(known[0].items, { gravel: 40, diamond: 1 });
    assert.deepEqual(walks, [[41, 64, 0], [0, 64, 0]]);
});

test('5 iron does not trigger, 6 does, and only between two jobs', async t => {
    const { held, known, calls, newJob } = agentIn(t, { bag: { raw_iron: 5 } });
    await calls(...digs);
    assert.equal(known.length, 0);
    held.set('raw_iron', 6);
    await calls(...digs);
    assert.equal(known.length, 0, 'in the middle of the job');
    newJob('Look for a village');
    await calls(...digs);
    assert.deepEqual(known[0].items, { raw_iron: 6 });
});

test('gems wait until their vein is done', async t => {
    let ore = true;
    const { known, calls } = agentIn(t, { bag: { diamond: 1 }, oreNear: () => ore });
    await calls('collectBlocks', { type: 'diamond_ore', num: 1 });
    assert.equal(known.length, 0);
    ore = false;
    await calls(...digs);
    assert.equal(known.length, 1);
});

test('a trip from home leaves with what it packs, and what the job names', async t => {
    const { held, calls } = agentIn(t, { bag: { oak_sapling: 3, gravel: 40, raw_iron: 2, iron_pickaxe: 1 }, home: [0, 64, 0], chests: [{ x: 2, y: 64, z: 0 }], job: 'Plant the oak saplings by the lake' });
    await calls('goToXYZ', { x: 20, y: 64, z: 0 });
    assert.equal(held.size, 4, 'twenty blocks are no trip');
    await calls('goToXYZ', { x: 200, y: 64, z: 0 });
    assert.deepEqual([...held.keys()].sort(), ['iron_pickaxe', 'oak_sapling']);
});

test('what the job needs is not put away, nor what was just fetched', async t => {
    const { held, known, calls, newJob } = agentIn(t, { bag: { iron_ingot: 8, stick: 2 }, job: 'Craft an iron pickaxe', chests: [{ x: 2, y: 64, z: 0 }] });
    await calls(...digs);
    assert.equal(held.get('iron_ingot'), 8, '3 stay, and 5 are not worth it');
    newJob('Go to the village');
    await calls('fetchItem', { item_name: 'diamond', num: 2 }, () => { held.set('diamond', 2); });
    await calls(...digs);
    assert.equal(held.get('diamond'), 2);
    assert.equal(known[0].items.iron_ingot, 8);
});

test('on the way home the camp it starts from is emptied, and home gets it', async t => {
    const { bot, held, known, calls, agent } = agentIn(t, { home: [300, 64, 0], chests: [{ x: 5, y: 64, z: 0, items: { diamond: 4, cobblestone: 9 } }, { x: 301, y: 64, z: 0 }] });
    const result = await calls('goToRememberedPlace', { name: 'home' }, () => { bot.entity.position.set(...agent.memory_bank.recallPlace('home')); });
    assert.match(result.text, /You took 4 diamonds along from your camp chest at 5, 64, 0\. .*You put 4 diamonds away in your chest at home/s);
    assert.deepEqual(known.map(chest => chest.items), [{ cobblestone: 9 }, { diamond: 4 }]);
    assert.equal(held.size, 0);
});

test('with a player it asks once and stays, and asks again only for a new find', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    const { agent, stash, held, known, chat, calls } = agentIn(t, { bag: { diamond: 5 }, job: null, playersNear: () => ['Alice'] });
    const pass = seconds => { for (let i = 0; i < seconds; i++) { t.mock.timers.tick(1000); stash.mode.update(); } };
    pass(60);
    assert.deepEqual(chat, ['I\'m carrying 5 diamonds. Want me to put them away in a chest?']);
    assert.equal(known.length, 0);
    assert.match(run(agent, SITUATION, () => [], 'brain').join('\n'), /You asked Alice whether to put 5 diamonds away\. On a yes, use stash\./);
    pass(600);
    assert.equal(chat.length, 1);
    await agent.handleMessage('Alice', () => calls(...digs));
    assert.equal(known.length, 0, 'nor does it go off on a job of theirs');
    held.delete('diamond');
    pass(5);
    held.set('diamond', 1);
    pass(20);
    assert.equal(chat.length, 2);
    assert.match(chat[1], /1 diamond\. Want me to put it away/);
});

test('!stash puts all of it away on a yes, however little it is', async t => {
    const { agent, held, known } = agentIn(t, { bag: { diamond: 1, raw_iron: 2, dirt: 5 }, job: null });
    const text = await agent.handleMessage('Alice', () => getCommand('!stash', agent).perform(agent));
    assert.match(text, /You put 1 diamond and 2 iron away in your chest at home/);
    assert.deepEqual([...held.keys()], ['dirt']);
    assert.equal(known[0].own, true);
});

test('with no chest and no wood it is said once, and not tried again and again', async t => {
    const { held, calls } = agentIn(t, { bag: { diamond: 2 }, wood: false });
    assert.match((await calls(...digs)).text, /You carry 2 diamonds and have no chest to put it in, nor the wood for one \(3 logs make one\)/);
    assert.equal((await calls(...digs)).text, 'Done.');
    assert.equal(held.get('diamond'), 2);
});

test('with its chests too far off and no wood for a new one it is told where the nearest is', async t => {
    const { agent, held, calls } = agentIn(t, { bag: { diamond: 2 }, wood: false, home: [300, 64, 0], chests: [{ x: 301, y: 64, z: 0 }, { x: -700, y: 64, z: 0, by: 'Cora', own: false }] });
    assert.match((await calls(...digs)).text, /You carry 2 diamonds and have no chest near to put it in, nor the wood for one \(3 logs make one\)\. The nearest you may use is your chest at home \(301, 64, 0\): 301 blocks east\./);
    const asked = await agent.handleMessage('Alice', () => getCommand('!stash', agent).perform(agent));
    assert.match(asked, /You could not put 2 diamonds away now: you have no chest near, nor the wood for one \(3 logs\)\. The nearest you may use is your chest at home/);
    assert.equal(held.get('diamond'), 2);
});

test('not with a mob near, not hurt, and not at night in the open', async t => {
    for (const change of [{ hostileNear: () => true }, { health: 6 }, { time: { timeOfDay: 15000 } }]) {
        const { bot, known, calls } = agentIn(t, { bag: { diamond: 2 }, ...change });
        if (change.health) bot.health = change.health;
        if (change.time) bot.time = change.time;
        assert.equal((await calls(...digs)).text, 'Done.');
        assert.equal(known.length, 0, JSON.stringify(change));
    }
});

test('a chest that takes none of it is not the end: one is put down beside it', async t => {
    const { known, calls } = agentIn(t, { bag: { diamond: 2 }, chests: [{ x: 2, y: 64, z: 0, full: true }] });
    await calls(...digs);
    assert.equal(known.length, 2);
    assert.equal(known[1].items.diamond, 2);
});

test('idle for a while it goes by itself, and the models are told where things are', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    const { agent, stash, known } = agentIn(t, { bag: { gold_ingot: 6 }, job: null });
    stash.mode.update();
    t.mock.timers.tick(9000);
    stash.mode.update();
    for (let i = 0; i < 50 && !known[0]?.items.gold_ingot; i++) await new Promise(resolve => { setImmediate(resolve); });
    assert.equal(known[0]?.items.gold_ingot, 6);
    assert.match(run(agent, SITUATION, () => [], 'brain').join('\n'), /Put away: 6 gold in your chest at home \(1, 64, 0\)\./);
});
