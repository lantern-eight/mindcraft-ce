// SPDX-License-Identifier: CC0-1.0
// Counting what an ice cave's ice did round a bot on a trip (tests/helpers/ice_watch.js), from block changes as
// mineflayer tells them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { watchIce } from './helpers/ice_watch.js';

const block = (name, x, y, z, age) => ({ name, position: new Vec3(x, y, z), getProperties: () => (age === undefined ? {} : { age }) });

function onIce() {
    const bot = Object.assign(new EventEmitter(), { entity: { position: new Vec3(0.5, 10, 0.5) } });
    return { bot, ice: watchIce(bot), change: (before, now) => bot.emit('blockUpdate', before, now) };
}

test('ice that cracks under the bot is counted once a block, and once more when it gives way', () => {
    const { ice, change } = onIce();
    change(block('brittle_ice', 0, 9, 0, 0), block('brittle_ice', 0, 9, 0, 1));
    change(block('brittle_ice', 0, 9, 0, 1), block('brittle_ice', 0, 9, 0, 2));
    change(block('brittle_ice', 1, 9, 0, 0), block('brittle_ice', 1, 9, 0, 1));
    change(block('brittle_ice', 0, 9, 0, 3), block('air', 0, 9, 0));
    assert.deepEqual(ice.counts(), { cracked: 2, broke: 1, icicles: 0 });
});

test('ice elsewhere, ice that heals and ice the bot dug are not counted', () => {
    const { bot, ice, change } = onIce();
    change(block('brittle_ice', 9, 9, 0, 0), block('brittle_ice', 9, 9, 0, 1));
    change(block('brittle_ice', 0, 9, 0, 2), block('brittle_ice', 0, 9, 0, 0));
    bot.emit('diggingStarted', block('brittle_ice', 1, 9, 1, 0));
    change(block('brittle_ice', 1, 9, 1, 0), block('water', 1, 9, 1));
    change(block('stone', 0, 9, 0), block('air', 0, 9, 0));
    assert.deepEqual(ice.counts(), { cracked: 0, broke: 0, icicles: 0 });
});

test('an icicle that comes down near the bot is one, however many pieces long; one across the cave is none', () => {
    const { bot, ice, change } = onIce();
    for (const y of [16, 17, 18]) change(block('icicle', 3, y, 0), block('air', 3, y, 0));
    change(block('icicle', 4, 16, 0), block('icicle', 4, 16, 0));
    change(block('icicle', 30, 16, 0), block('air', 30, 16, 0));
    assert.equal(ice.counts().icicles, 1);
    ice.stop();
    change(block('icicle', 5, 16, 0), block('air', 5, 16, 0));
    assert.equal(ice.counts().icicles, 1, 'nothing is counted once the trip is over');
    assert.equal(bot.listenerCount('blockUpdate') + bot.listenerCount('diggingStarted'), 0);
});
