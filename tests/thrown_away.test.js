// SPDX-License-Identifier: CC0-1.0
// What the bot throws away it leaves lying: the mode that collects items, and the sweep after a kill, pass it by.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { threwAway, watchLately } from '../src/agent/library/lately.js';
import { discard } from '../src/agent/library/skills.js';

function botWith(count) {
    const bot = Object.assign(new EventEmitter(), { username: 'andy', output: '', interrupt_code: false, supportFeature: () => true, getEquipmentDestSlot: () => 36, entity: { position: new Vec3(0, 64, 0) }, entities: {} });
    let left = count;
    const dirt = () => (left > 0 ? [{ name: 'dirt', type: 1, slot: 9, count: left }] : []);
    bot.inventory = Object.assign(new EventEmitter(), { items: dirt, slots: [], findInventoryItem: () => dirt()[0] ?? null });
    const item = (id, name, at = new Vec3(1, 64, 0)) => ({ id, name: 'item', position: at, getDroppedItem: () => ({ name }) });
    bot.transfer = ({ count: thrown }) => { left -= thrown; bot.emit('entitySpawn', item(5, 'dirt')); return Promise.resolve(); };
    watchLately(bot);
    return { bot, item };
}

test('an item it threw is known by its entity, and one of the same kind that was there is not', async () => {
    const { bot, item } = botWith(3);
    bot.emit('entitySpawn', item(4, 'dirt'));
    assert.equal(await discard(bot, 'dirt'), true);
    bot.emit('entitySpawn', item(6, 'cobblestone')); // dug beside it meanwhile
    bot.emit('entitySpawn', item(7, 'dirt', new Vec3(9, 64, 0)));
    assert.deepEqual([4, 5, 7].map(id => threwAway(bot, item(id, 'dirt'))), [false, true, false]);
    assert.equal(threwAway(bot, item(6, 'cobblestone')), false);
});
