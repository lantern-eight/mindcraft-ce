// SPDX-License-Identifier: CC0-1.0
// A tool that broke in the bot's hand is told once, under what the model reads next (src/agent/toolcare/broke.js). One
// that was put away, thrown out or moved is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { installToolCare } from '../../src/agent/toolcare/install.js';
import { LAST_SEEN } from '../../src/agent/library/points.js';
import { asRead } from '../helpers/news.js';
import { answer } from '../helpers/slots.js';
import { giveBag, thing } from '../helpers/tool_bag.js';

const moment = () => new Promise(resolve => setImmediate(resolve));
/**
 * A bot with a tool in hand, and what the model reads of a result after. A dig or a hit uses the tool once, and the server
 * says so a moment after it.
 */
async function holding(tool, others = []) {
    const bot = Object.assign(new EventEmitter(), { output: '', entity: { position: new Vec3(0, 64, 0), effects: {} }, pathfinder: { bestHarvestTool: () => null }, tool: { equipForBlock: () => Promise.resolve() } });
    giveBag(bot, [tool, ...others]);
    await bot.equip(tool);
    // The block goes first, then the tool, and only then is the dig over for who asked for it.
    bot.dig = () => new Promise(resolve => setImmediate(() => { bot.emit('diggingCompleted', {}); bot.wear(); resolve(); }));
    bot.attack = () => { setImmediate(bot.wear); };
    const agent = { bot };
    installToolCare(agent, { config: { tool_care: true } });
    return { agent, bot, dig: () => bot.dig(), read: reader => asRead(agent, 'Done.', reader) };
}

test('a pickaxe that breaks in a dig is told once, with what is left of the kind', async () => {
    const { dig, read } = await holding(thing('iron_pickaxe', { left: 2 }), [thing('stone_pickaxe'), thing('stone_axe')]);
    await dig();
    assert.equal(read(), 'Done.', 'it has a use left');
    await dig();
    assert.equal(read(), 'Done.\nYour iron_pickaxe wore out and broke. You have: stone_pickaxe.');
    assert.equal(read(), 'Done.');
});

test('a sword that breaks in a fight is told too', async () => {
    const { bot, read } = await holding(thing('stone_sword', { left: 1 }));
    bot.attack();
    await moment();
    assert.equal(read(), 'Done.\nYour stone_sword wore out and broke at 0, 64, 0. You have no other sword.');
});

test('with none of its kind left, a chest that holds one is told of', async () => {
    const { agent, dig, read } = await holding(thing('iron_pickaxe', { left: 1 }), [thing('stone_axe')]), asked = [];
    answer(agent, LAST_SEEN, ({ item }) => { asked.push(...item); return 'You remember 1 stone_pickaxe in the chest at 40, 64, 0.'; });
    await dig();
    assert.equal(read(), 'Done.\nYour iron_pickaxe wore out and broke at 0, 64, 0. You have no other pickaxe. You remember 1 stone_pickaxe in the chest at 40, 64, 0.');
    assert.ok(asked.includes('diamond_pickaxe') && !asked.includes('stone_axe'), asked.join());
});

test('who reads it later is told what the bag has by then', async () => {
    const { bot, dig, read } = await holding(thing('iron_pickaxe', { left: 1 }));
    await dig();
    assert.equal(read('task'), 'Done.\nYour iron_pickaxe wore out and broke at 0, 64, 0. You have no other pickaxe.');
    bot.inventory.updateSlot(37, thing('stone_pickaxe'));
    assert.equal(read('brain'), 'Done.\nYour iron_pickaxe wore out and broke. You have: stone_pickaxe.');
});

test('the last one of its kind is told with where it broke: a bot deep in rock has to know how far it is from home', async () => {
    const { bot, dig, read } = await holding(thing('iron_pickaxe', { left: 1 }), [thing('stone_axe')]);
    bot.entity.position = new Vec3(-548.3, -40, -798.6);
    await dig();
    bot.entity.position = new Vec3(-540, -38, -790);
    assert.equal(read(), 'Done.\nYour iron_pickaxe wore out and broke at -549, -40, -799. You have no other pickaxe.');
});

test('a tool that leaves the hand another way has not broken', async () => {
    for (const leave of [
        ({ bot }) => bot.inventory.updateSlot(36, null), // no work was done with it
        ({ bot }) => { // a click took it: the slot empties, then it is on the cursor
            const held = bot.heldItem;
            bot.emit('diggingCompleted', {});
            bot.inventory.updateSlot(36, null);
            bot.inventory.selectedItem = held;
        },
        async ({ bot, dig }) => { bot.currentWindow = {}; await dig(); }, // it went into a chest
        ({ bot }) => { // thrown out on Bedrock: counted down, then the slot empties, and no cursor comes into it
            bot.emit('diggingCompleted', {});
            bot.heldItem.count--;
            bot.inventory.updateSlot(36, null);
        },
        ({ bot }) => { // moved to another slot on Bedrock
            bot.emit('diggingCompleted', {});
            bot.inventory.updateSlot(20, bot.heldItem);
            bot.inventory.updateSlot(36, null);
        },
        async ({ bot, dig }) => { await dig(); await moment(); bot.emit('death'); }, // the server empties the bag, then says it is dead
        ({ bot }) => { bot.emit('diggingCompleted', {}); bot.inventory.updateSlot(36, null); bot.emit('death'); }, // in one breath
        ({ bot }) => { bot.emit('diggingCompleted', {}); bot.emit('death'); bot.inventory.updateSlot(36, null); }, // or the other way round
    ]) {
        const { read, ...at } = await holding(thing('iron_pickaxe', { left: 1 }));
        await leave(at);
        await moment();
        assert.equal(read(), 'Done.');
    }
    const fresh = await holding(thing('iron_pickaxe'));
    await fresh.dig();
    fresh.bot.inventory.updateSlot(36, null);
    assert.equal(fresh.read(), 'Done.', 'one with uses left was taken or lost');
});
