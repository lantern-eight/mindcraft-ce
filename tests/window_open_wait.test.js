// SPDX-License-Identifier: CC0-1.0
// Waiting for a window, on the mineflayer that is installed, with its patch (patches/): a server that won't open one
// says nothing, so the wait has to be short, and a stopped action has to be able to end it. And taking from a
// chest with no empty slot, while a stack of the same item has room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { opening } from '../src/agent/library/windows.js';
import { GAME_VERSION } from './helpers/game_version.js';

const require = createRequire(import.meta.url);

// A bot with mineflayer's own inventory plugin, on a server that never answers.
function inventoryBot() {
    const bot = Object.assign(new EventEmitter(), { version: GAME_VERSION, registry: require('prismarine-registry')(GAME_VERSION), interrupt_code: false });
    Object.assign(bot, { protocolVersion: bot.registry.version.version, supportFeature: bot.registry.supportFeature });
    bot._client = Object.assign(new EventEmitter(), { write: () => {} });
    require('mineflayer/lib/plugins/inventory.js')(bot, {});
    bot.quickBarSlot = 0;
    bot.activateBlock = () => {};
    return bot;
}

test('a stopped action does not wait for a window that never comes', async () => {
    const bot = inventoryBot();
    const started = Date.now();
    setTimeout(() => { bot.interrupt_code = true; }, 50);
    await assert.rejects(opening(bot, () => bot.openBlock({ name: 'chest' })), /called off/);
    assert.ok(Date.now() - started < 1500, `it waited ${Date.now() - started} ms`);
    assert.equal(bot.listenerCount('windowOpen'), 1, 'only the closer of a late window is left listening');
    bot.cancelWindowOpen(); // nothing is waiting: it does nothing
});

test('and one that nobody stops is given up after bot.windowOpenTimeout', async () => {
    const bot = inventoryBot();
    assert.equal(bot.windowOpenTimeout, 4000);
    bot.windowOpenTimeout = 50;
    await assert.rejects(bot.openBlock({ name: 'chest' }), /did not fire within timeout of 50ms/);
});

test('with no empty slot, what still fits on a stack the bot holds is taken out of a chest', async () => {
    const bot = inventoryBot();
    const Item = require('prismarine-item')(bot.registry);
    const item = (name, count) => new Item(bot.registry.itemsByName[name].id, count);
    const fill = (slots, from, to) => { for (let slot = from; slot < to; slot++) slots(slot, item('dirt', 64)); };
    const chest = require('prismarine-windows')(bot.registry).createWindow(1, 'minecraft:generic_9x3', 'Chest');
    chest.updateSlot(0, item('cobblestone', 10));
    fill((slot, stack) => chest.updateSlot(slot, stack), chest.inventoryStart, chest.inventoryEnd);
    fill((slot, stack) => bot.inventory.updateSlot(slot, stack), bot.inventory.inventoryStart, bot.inventory.inventoryEnd);
    const open = bot.openBlock({ name: 'chest' });
    bot.currentWindow = chest;
    bot.emit('windowOpen', chest);
    await open;
    const cobblestone = bot.registry.itemsByName.cobblestone.id;
    await assert.rejects(chest.withdraw(cobblestone, null, 5), /inventory is full/, 'nothing to put it on');
    chest.updateSlot(chest.inventoryStart, item('cobblestone', 40));
    await chest.withdraw(cobblestone, null, 5);
    assert.equal(chest.slots[chest.inventoryStart].count, 45);
    assert.equal(chest.slots[0].count, 5);
});
