// SPDX-License-Identifier: CC0-1.0
// Handing an item to a player (src/agent/storage/hand_over.js): it looks round for a player out of view, throws only
// what was asked from where a throw lands in their reach, and says whether the player took it. No game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { giveStandingPlan } from '../../src/agent/library/skills.js';
import { handOver } from '../../src/agent/storage/hand_over.js';
import { pathfinderBot } from '../helpers/pathfinder_bot.js';

const SOON = { collectTimeoutMs: 500, pollMs: 10 };

/** Gives a bot a bag of these stacks and a throw. `takes`: whether Alice picks up what is thrown. */
function withBag(bot, { stacks, takes = true }) {
    const bag = stacks.map(([name, count], slot) => ({ name, count, slot, type: name }));
    const slots = Array(46).fill(null);
    bot.inventory = { slots, items: () => bag.filter(s => s.count > 0), findInventoryItem: name => bag.find(s => s.name === name && s.count > 0) ?? null };
    // Nothing is worn: once the stacks are gone, discard looks at the equipment slots and finds them empty.
    bot.getEquipmentDestSlot = () => 45;
    bot.thrown = [];
    let id = 100;
    // A stack is thrown with bot.transfer, out of its own slot to outside the window (discard, library/skills.js).
    bot.transfer = async ({ itemType: type, sourceStart, count: n }) => {
        bag.find(s => s.slot === sourceStart).count -= n;
        bot.thrown.push([type, n]);
        bot.events.push('throw');
        const drop = { id: id++, name: 'item', position: bot.entity.position.clone(), getDroppedItem: () => ({ name: type, count: n }) };
        bot.emit('itemDrop', drop);
        if (takes) setTimeout(() => bot.emit('playerCollect', bot.entities[7], drop), 20);
    };
    return bot;
}
const alice = at => ({ id: 7, type: 'player', name: 'player', username: 'Alice', position: at, height: 1.8, eyeHeight: 1.62 });

/** A bot with Alice standing 3 blocks east of it, where it can throw to her as it stands. */
function fakeBot(options) {
    const bot = new EventEmitter();
    bot.username = 'Andy';
    bot.output = '';
    bot.entity = { id: 1, username: 'Andy', position: new Vec3(0, 64, 0) };
    bot.entities = { 7: alice(new Vec3(3, 64, 0)) };
    bot.events = [];
    bot.supportFeature = () => false;
    bot.lookAt = async at => { bot.events.push('turn'); bot.lookedAt = at; };
    bot.waitForTicks = async ticks => { bot.events.push(`wait ${ticks} ticks`); };
    return withBag(bot, options);
}

test('it throws only as many as asked, and sees them taken', async () => {
    const bot = fakeBot({ stacks: [['iron_ingot', 3], ['iron_ingot', 64], ['bread', 6]] });
    const result = await handOver(bot, 'iron_ingot', 'Alice', 10, SOON);
    assert.deepEqual(result, { thrown: 10, taken: true });
    assert.deepEqual(bot.thrown, [['iron_ingot', 3], ['iron_ingot', 7]]);
    assert.equal(bot.inventory.items().find(s => s.name === 'bread').count, 6);
});

test('standing too close, it steps back to where a throw lands in the player\'s reach before it throws', async t => {
    // From two blocks off a throw can land two blocks past the player, who picks it up from under one and a half.
    const bot = withBag(Object.assign(pathfinderBot({ blocks: (x, y) => (y <= 69 ? 'stone' : 'air'), position: new Vec3(0.5, 70, 0.5) }),
        { username: 'Andy', output: '', events: [], modes: { isOn: () => false, pause() {} } }), { stacks: [['iron_ingot', 5]] });
    bot.entities[7] = alice(new Vec3(2.5, 70, 0.5));
    let from = null, done = false;
    const { transfer } = bot;
    bot.transfer = (...args) => { from = Math.hypot(bot.entity.position.x - 2.5, bot.entity.position.z - 0.5); return transfer(...args); };
    const giving = handOver(bot, 'iron_ingot', 'Alice', 5, SOON).finally(() => { done = true; });
    t.after(() => { bot.interrupt_code = true; bot.pathfinder.setGoal(null); bot.end(); });
    for (let tick = 0; tick < 400 && !done; tick++) {
        await bot.tick();
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.ok(done, `it handed the iron over; the bot at ${bot.entity.position}: ${bot.output}`);
    assert.deepEqual(await giving, { thrown: 5, taken: true });
    assert.equal(giveStandingPlan(from).action, 'toss', `thrown from ${from?.toFixed(2)} blocks off`);
});

test('a player it does not know is there gets nothing, and one who never picks it up is said so', async () => {
    const nobody = await handOver(fakeBot({ stacks: [['bread', 6]] }), 'bread', 'Bob', 2, SOON);
    assert.equal(nobody.thrown, 0);
    assert.match(nobody.problem, /don't know where Bob is/);
    const untaken = await handOver(fakeBot({ stacks: [['bread', 6]], takes: false }), 'bread', 'Alice', 2, { ...SOON, collectTimeoutMs: 100 });
    assert.deepEqual(untaken, { thrown: 2, taken: false });
});

test('a player out of view is looked round for first, as one who fetched something turns back to the asker', async () => {
    // Alice is behind the bot until it has turned: the second look round brings her into view.
    const bot = fakeBot({ stacks: [['iron_ingot', 5]] });
    const her = bot.entities[7];
    delete bot.entities[7];
    let turns = 0;
    const lookFor = async (b, found) => {
        while (!found() && turns < 8) if (++turns === 2) bot.entities[7] = her;
    };
    const result = await handOver(bot, 'iron_ingot', 'Alice', 5, { ...SOON, lookFor });
    assert.deepEqual(result, { thrown: 5, taken: true });
    assert.equal(turns, 2, 'it stopped turning once she was in view');
    // Nowhere in view after a whole look round: it says so, and throws nothing.
    const away = fakeBot({ stacks: [['bread', 6]] });
    delete away.entities[7];
    let looked = false;
    const nobody = await handOver(away, 'bread', 'Alice', 2, { ...SOON, lookFor: async () => { looked = true; } });
    assert.ok(looked);
    assert.equal(nobody.thrown, 0);
    assert.match(nobody.problem, /don't know where Alice is/);
});

test('the turn toward the player reaches the server before the throw', async () => {
    // The server throws the way it last heard the bot face; a turn goes out with the next movement packet.
    const bot = fakeBot({ stacks: [['iron_ingot', 5]] });
    await handOver(bot, 'iron_ingot', 'Alice', 5, SOON);
    assert.deepEqual(bot.events, ['turn', 'wait 2 ticks', 'throw']);
});

test('a throw the server refuses ends the handing over, with what did leave counted', async () => {
    const refusing = fakeBot({ stacks: [['bread', 6]] });
    refusing.transfer = async () => { throw new Error('refused'); };
    assert.deepEqual(await handOver(refusing, 'bread', 'Alice', 2, SOON), { thrown: 0, taken: false, problem: 'refused' });
    const half = fakeBot({ stacks: [['bread', 3], ['bread', 6]] });
    const { transfer } = half;
    let throws = 0;
    half.transfer = async (...args) => { if (++throws > 1) throw new Error('refused'); return transfer(...args); };
    assert.deepEqual(await handOver(half, 'bread', 'Alice', 5, SOON), { thrown: 3, taken: false, problem: 'refused' });
});
