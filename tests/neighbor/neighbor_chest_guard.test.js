// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules at the chest itself: whatever opens a chest, what it takes out or puts in follows the
// chest rule, so code the model writes with the bot's own `openContainer` is held to it as the chest skills are.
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
