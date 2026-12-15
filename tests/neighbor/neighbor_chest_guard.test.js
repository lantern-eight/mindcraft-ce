// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules at the chest itself: whatever opens a chest and whatever moves the items, what is taken out
// or put in follows the chest rule, so code the model writes with the bot's own `openContainer` and clicks is held
// to it as the chest skills are.
// A stand-in bot whose chests hand out windows as mineflayer's do. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { guardChests } from '../../src/agent/neighbor/enforce.js';
import { trustOpen } from '../../src/agent/library/chest_rule.js';
import { attach } from '../helpers/attach.js';

/** The chest guard alone on a bot, until the returned function is called. */
const guard = (bot, rule) => attach(bot, ctx => { guardChests(ctx, rule); return ctx.stop; });

/** A spawned bot with mineflayer's ways into a container: openContainer and openChest go through openBlock. */
function botWithChests() {
    const moved = [];
    const bot = new EventEmitter();
    bot.entity = {};
    bot.openBlock = async block => ({
        block,
        withdraw: async (type, metadata, count) => { moved.push(['out', block.name, count]); },
        deposit: async (type, metadata, count) => { moved.push(['in', block.name, count]); },
        close: () => {},
    });
    bot.openContainer = block => bot.openBlock(block);
    bot.openChest = bot.openContainer;
    return { bot, moved };
}
const chest = (x, name = 'chest') => ({ name, position: { x, y: 64, z: 0 } });
// The rule: the chest at x 2 is someone's, the one at x 4 is taken from and never filled.
const rule = {
    refusal: (block, way) => (block.name !== 'chest' ? null
        : block.position.x === 2 ? `The chest at 2, 64, 0 is Alice's.`
        : block.position.x === 4 && way === 'put' ? 'The chest at 4, 64, 0 is loot.' : null),
};

test('taking from or putting into a chest that is someone\'s is refused at the window, however it was opened', async () => {
    const { bot, moved } = botWithChests();
    guard(bot, rule);
    for (const open of ['openContainer', 'openChest', 'openBlock']) {
        const window = await bot[open](chest(2));
        await assert.rejects(() => window.withdraw(1, null, 5), error => {
            assert.equal(error.message, 'Taking from the chest refused: The chest at 2, 64, 0 is Alice\'s.');
            assert.equal(error.code, 'good_neighbor');
            return true;
        });
        await assert.rejects(() => window.deposit(1, null, 5), /Putting into the chest refused: The chest at 2, 64, 0 is Alice's\./);
        window.close();
    }
    assert.deepEqual(moved, []);
});

test('a chest the bot may use is used, and each way is asked for by itself', async () => {
    const { bot, moved } = botWithChests();
    guard(bot, rule);
    const own = await bot.openContainer(chest(0));
    await own.withdraw(1, null, 3);
    await own.deposit(1, null, 2);
    const loot = await bot.openContainer(chest(4));
    await loot.withdraw(1, null, 1);
    await assert.rejects(() => loot.deposit(1, null, 1), /is loot/);
    // A furnace is no chest: the rule has nothing to say of it.
    const furnace = await bot.openContainer(chest(2, 'furnace'));
    await furnace.deposit(1, null, 8);
    assert.deepEqual(moved, [['out', 'chest', 3], ['in', 'chest', 2], ['out', 'chest', 1], ['in', 'furnace', 8]]);
});

test('the rule is asked when the items move, not when the chest opens', async () => {
    const { bot, moved } = botWithChests();
    let asked = false;
    guard(bot, { refusal: () => (asked ? null : 'Nobody has said whose it is.') });
    const window = await bot.openContainer(chest(0));
    await assert.rejects(() => window.withdraw(1, null, 1), /Nobody has said/);
    asked = true;   // a player speaks while it stands open
    await window.withdraw(1, null, 1);
    assert.deepEqual(moved, [['out', 'chest', 1]]);
});

test('chest sorting opens a chest by its own rules: that opening is not asked about, the next one is', async () => {
    const { bot, moved } = botWithChests();
    guard(bot, rule);
    const block = chest(2);
    trustOpen(block);
    const sorting = await bot.openContainer(block);
    await sorting.withdraw(1, null, 5);
    await sorting.deposit(1, null, 5);
    assert.deepEqual(moved, [['out', 'chest', 5], ['in', 'chest', 5]]);
    // The same block opened again, by something else.
    const again = await bot.openContainer(block);
    await assert.rejects(() => again.withdraw(1, null, 5), /Alice's/);
});

test('a window the game hands out again for another chest follows that chest', async () => {
    const { bot, moved } = botWithChests();
    // An adapter that keeps one window object for every chest.
    const one = { withdraw: async () => { moved.push('out'); }, deposit: async () => { moved.push('in'); }, close: () => {} };
    bot.openBlock = async () => one;
    guard(bot, rule);
    const first = await bot.openContainer(chest(2));
    await assert.rejects(() => first.withdraw(1, null, 1), /Alice's/);
    const second = await bot.openContainer(chest(0));
    await second.withdraw(1, null, 1);
    const third = await bot.openContainer(chest(2));
    await assert.rejects(() => third.withdraw(1, null, 1), /Alice's/);
    assert.deepEqual(moved, ['out']);
});

test('the guard goes on once the bot has spawned, and comes off again', async () => {
    const { bot, moved } = botWithChests();
    const openBlock = bot.openBlock;
    delete bot.openBlock;
    delete bot.entity;
    const stop = guard(bot, rule);
    bot.openBlock = openBlock;      // the plugins load
    bot.entity = {};
    bot.emit('spawn');
    const window = await bot.openBlock(chest(2));
    await assert.rejects(() => window.withdraw(1, null, 1), /Alice's/);
    stop();
    const free = await bot.openBlock(chest(2));
    await free.withdraw(1, null, 1);
    assert.deepEqual(moved, [['out', 'chest', 1]]);
});

/**
 * A bot with mineflayer's other ways to move items in an open window: a click on a slot, a transfer between
 * ranges, a move from one slot to another, a shift-click out of a slot, and putting down what the cursor holds.
 * A window numbers the chest's slots first (0 to 26 here), then the bot's own.
 */
function botWithClicks() {
    const { bot } = botWithChests();
    const moved = [];
    const openBlock = bot.openBlock;
    bot.openBlock = async block => {
        const window = await openBlock(block);
        Object.assign(window, { inventoryStart: 27, slots: [], selectedItem: null });
        window.slots[0] = { type: 1, name: 'diamond' };
        window.slots[30] = { type: 2, name: 'dirt' };
        bot.currentWindow = window;
        return window;
    };
    bot.currentWindow = null;
    bot.clickWindow = async (slot, button, mode) => { moved.push(['click', slot, mode]); };
    bot.transfer = async options => { moved.push(['transfer', options.sourceStart, options.destStart]); };
    bot.moveSlotItem = async (from, to) => { moved.push(['move', from, to]); };
    bot.putAway = async slot => { moved.push(['put away', slot]); };
    bot.putSelectedItemRange = async (start, end) => { moved.push(['put down', start, end]); };
    return { bot, moved };
}

test('a click, a transfer or a slot move in a chest window follows the chest rule as taking and putting do', async () => {
    const { bot, moved } = botWithClicks();
    guard(bot, rule);
    await bot.openContainer(chest(2));
    const refusedTake = /Taking from the chest refused: The chest at 2, 64, 0 is Alice's\.$/;
    const refusedPut = /Putting into the chest refused: The chest at 2, 64, 0 is Alice's\.$/;
    // A refusal comes at once, so code that doesn't wait for the call still gets it.
    assert.throws(() => bot.clickWindow(0, 0, 0), refusedTake, 'picking up a chest slot');
    assert.throws(() => bot.clickWindow(0, 0, 1), refusedTake, 'a shift-click out of the chest');
    assert.throws(() => bot.clickWindow(30, 0, 1), refusedPut, 'a shift-click from the bag into the chest');
    assert.throws(() => bot.transfer({ sourceStart: 0, sourceEnd: 27, destStart: 27, destEnd: 63, itemType: 1 }), refusedTake);
    assert.throws(() => bot.transfer({ sourceStart: 27, sourceEnd: 63, destStart: 0, destEnd: 27, itemType: 2 }), refusedPut);
    assert.throws(() => bot.moveSlotItem(0, 30), refusedTake);
    assert.throws(() => bot.moveSlotItem(30, 1), refusedPut);
    assert.throws(() => bot.putAway(0), refusedTake);
    assert.throws(() => bot.putSelectedItemRange(0, 27, bot.currentWindow, null), refusedPut);
    bot.currentWindow.selectedItem = { type: 2, name: 'dirt' };
    assert.throws(() => bot.clickWindow(1, 0, 0), refusedPut, 'putting down what the cursor holds');
    // Within the bot's own bag nothing touches the chest.
    await bot.clickWindow(30, 0, 0);
    await bot.moveSlotItem(30, 31);
    await bot.transfer({ sourceStart: 27, sourceEnd: 54, destStart: 54, destEnd: 63, itemType: 2 });
    assert.deepEqual(moved, [['click', 30, 0], ['move', 30, 31], ['transfer', 27, 54]]);
});

test('clicks in a chest the bot may take from but not fill: taking goes, putting is refused', async () => {
    const { bot, moved } = botWithClicks();
    guard(bot, rule);
    await bot.openContainer(chest(4));
    await bot.clickWindow(0, 0, 1);
    await bot.moveSlotItem(0, 30);
    assert.throws(() => bot.clickWindow(30, 0, 1), /is loot/);
    // Closed, the bot's own inventory is its own.
    bot.currentWindow = null;
    await bot.clickWindow(10, 0, 0);
    assert.deepEqual(moved, [['click', 0, 1], ['move', 0, 30], ['click', 10, 0]]);
});

test('clicks in a window chest sorting opened by its own rules are not asked about', async () => {
    const { bot, moved } = botWithClicks();
    guard(bot, rule);
    const block = chest(2);
    trustOpen(block);
    await bot.openContainer(block);
    await bot.clickWindow(0, 0, 0);
    await bot.moveSlotItem(30, 1);
    assert.deepEqual(moved, [['click', 0, 0], ['move', 30, 1]]);
});
