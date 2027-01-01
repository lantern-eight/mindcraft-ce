// SPDX-License-Identifier: CC0-1.0
// A Bedrock server sends no moos and groans, so the bot's game makes them up, as a player's does: from each mob that has
// a voice, every 8 to 24 seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { everydayNoises } from '../../src/agent/bedrock/everyday_noises.js';

const at = { x: 3.5, y: -59, z: 1.5 };

/** What is heard over `seconds` of the game's time, as [name, second]. */
function listen(t, bot, seconds, random) {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    const heard = [], stop = everydayNoises(bot, (name, position) => { assert.deepEqual(position, at); heard.push([name, Date.now() / 1000]); }, { random });
    for (let second = 0; second < seconds; second++) t.mock.timers.tick(1000);
    stop();
    const count = heard.length;
    t.mock.timers.tick(60_000);
    assert.equal(heard.length, count, 'silent once it has stopped');
    return heard;
}

test('each mob with a voice is heard again and again, at the game\'s pace', t => {
    const bot = { entities: { 1: { id: 1, name: 'player', position: at }, 2: { id: 2, name: 'witch', position: at }, 3: { id: 3, name: 'creeper', position: at }, 4: { id: 4, name: 'item', position: at } } };
    const heard = listen(t, bot, 120, () => 0.5);
    assert.deepEqual([...new Set(heard.map(([name]) => name))], ['entity.witch.ambient']);
    const times = heard.map(([, second]) => second), gaps = times.slice(1).map((second, i) => second - times[i]);
    assert.ok(times[0] <= 24 && times.length > 5, `heard at ${times}`);
    assert.ok(gaps.every(gap => gap >= 8 && gap <= 24.5), `${gaps} seconds apart`);
});

test('a mob that is gone is not heard, and one that comes back is', t => {
    const witch = { id: 2, name: 'witch', position: at }, bot = { entities: {} };
    assert.deepEqual(listen(t, bot, 60, Math.random), []);
    t.mock.timers.reset();
    bot.entities[2] = witch;
    assert.ok(listen(t, bot, 60, Math.random).length >= 2);
});
