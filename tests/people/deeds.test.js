// SPDX-License-Identifier: CC0-1.0
// What people do for the bot and to it, told from what it sees: a thing tossed from someone's hands that it picks up,
// and a blow from someone who swings at it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { attach } from '../helpers/attach.js';
import { watchDeeds } from '../../src/agent/people/deeds.js';

function scene(t) {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    let id = 0;
    const entity = (type, username, x, z = 0, more = {}) => ({ id: ++id, type, name: type, username, position: new Vec3(x, 64, z), height: 1.8, eyeHeight: 1.62, yaw: 0, pitch: 0, ...more });
    const me = entity('player', 'Andy', 0);
    // In mineflayer a yaw of 0 looks north (-z), and it grows to the left: from x = 2 the bot is to the west.
    const sam = entity('player', 'Sam', 2, 0, { yaw: Math.PI / 2 }), rob = entity('player', 'Rob', -3, 0, { yaw: Math.PI / 2 });
    const bot = Object.assign(new EventEmitter(), { username: 'Andy', entity: me, entities: { [me.id]: me, [sam.id]: sam, [rob.id]: rob } });
    const deeds = [];
    attach({ name: 'Andy', bot }, ctx => watchDeeds(ctx, (name, kind, what) => deeds.push([name, kind, what?.what, what?.count])));
    const item = (name, count, at) => { const drop = { ...entity('other', undefined, 0), name: 'item', position: at, getDroppedItem: () => ({ name, count }) }; bot.entities[drop.id] = drop; bot.emit('entitySpawn', drop); return drop; };
    return { t, bot, me, sam, rob, deeds, item, hands: who => who.position.offset(0, 1.32, 0), take: drop => bot.emit('playerCollect', me, drop) };
}

test('a thing someone tosses, and the bot picks up, is a gift from them', t => {
    const { item, hands, sam, take, deeds } = scene(t);
    take(item('bread', 3, hands(sam)));
    assert.deepEqual(deeds, [['Sam', 'gift', 'bread', 3]]);
});

test('what drops from a block, what lies there for long and what someone else takes is no gift', t => {
    const { bot, item, hands, sam, rob, take, deeds } = scene(t);
    take(item('cobblestone', 1, sam.position.offset(1.5, 0.3, 0)));
    bot.emit('playerCollect', rob, item('bread', 1, hands(sam)));
    const old = item('dirt', 1, hands(sam));
    t.mock.timers.tick(120_000);
    take(old);
    assert.deepEqual(deeds, []);
});

test('what someone drops as they die is no gift', t => {
    const { bot, item, hands, sam, take, deeds } = scene(t);
    const before = item('diamond', 2, hands(sam));
    bot.emit('entityDead', sam);
    const after = item('iron_ingot', 5, hands(sam));
    take(before); take(after);
    assert.deepEqual(deeds, []);
});

test('a blow is down to who swung at the bot just then, near and facing it', t => {
    const { bot, me, sam, rob, deeds } = scene(t);
    const hits = () => deeds.map(deed => deed.slice(0, 2));
    const quiet = () => t.mock.timers.tick(2000);
    bot.emit('entityHurt', me);
    quiet();
    bot.emit('entitySwingArm', sam);
    assert.deepEqual(hits(), [], 'nobody swung then: a fall, a mob');
    quiet();
    bot.emit('entitySwingArm', rob);
    bot.emit('entityHurt', me);
    assert.deepEqual(hits(), [], 'Rob digs with his back to the bot');
    quiet();
    bot.emit('entitySwingArm', sam);
    bot.emit('entityHurt', sam);
    assert.deepEqual(hits(), [], 'someone else was hurt');
    quiet();
    bot.emit('entitySwingArm', sam);
    bot.emit('entityHurt', me);
    assert.deepEqual(hits(), [['Sam', 'hit']]);
    bot.emit('entityHurt', me);
    assert.equal(deeds.length, 1, 'one swing, one blow');
    quiet();
    bot.emit('entityHurt', me);
    bot.emit('entitySwingArm', sam);
    assert.equal(deeds.length, 2, 'the swing may be told after the hurt');
    quiet();
    sam.position = new Vec3(9, 64, 0);
    bot.emit('entitySwingArm', sam);
    bot.emit('entityHurt', me);
    assert.equal(deeds.length, 2, 'too far off');
});
