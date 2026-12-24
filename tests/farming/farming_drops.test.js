// SPDX-License-Identifier: CC0-1.0
// Fetching the drops of a cut crop, with the real pathfinder walking real physics. A drop hops up as it leaves its
// plant and comes to rest a moment later, lower on farmland than on the grass beside it. Wherever in that the bot
// first sees it, it walks over, picks it up and gets on with its round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { collectDrops } from '../../src/agent/farming/tend.js';
import { pathfinderBot } from '../helpers/pathfinder_bot.js';

// Farmland at y 69 from x 3 to 9 and z -2 to 2, grass round it, everything on top cut.
const inField = (x, z) => x >= 3 && x <= 9 && z >= -2 && z <= 2;
const cells = [];
for (let x = 3; x <= 9; x++) for (let z = -2; z <= 2; z++) cells.push({ x, y: 69, z });
const FIELD = { cells, between: [] };
// The same field with a cell of water in its middle.
const WATER = { x: 6, y: 69, z: 0, name: 'water' };
const isWater = c => c.x === WATER.x && c.z === WATER.z;
const WATERED = { cells: cells.filter(c => !isWater(c)), between: [WATER] };
// The most ticks a pick-up a few steps away may take: a drop is at rest within one second, and the walk takes another.
const SOON = 100;
// The game hands a fresh drop over once it is half a second old.
const PICKUP_DELAY = 10;

/**
 * A drop in the bot's world: it falls to the ground under it, or the water's bed, drifting `drift` along x for its first
 * ten ticks, and goes into the bag when the bot is in reach of it. In water it floats up from the bed.
 */
function dropAt(bot, id, [x, y, z], velocity = 0, { drift = 0 } = {}) {
    const item = { id, name: 'item', type: 'object', isValid: true, height: 0.25, width: 0.25, position: new Vec3(x, y, z) };
    const inWater = () => bot.blockAt(new Vec3(item.position.x, 69, item.position.z)).name === 'water';
    const ground = () => (inWater() ? 69 : inField(Math.floor(item.position.x), Math.floor(item.position.z)) ? 69.9375 : 70);
    let age = 0, up = velocity;
    bot.entities[id] = item;
    bot.on('physicsTick', () => {
        if (!item.isValid) return;
        if (age < 10) item.position.x += drift / 10;
        const floats = inWater() && item.position.y < 69.8;
        item.position.y = Math.max(ground(), item.position.y + up);
        up = floats ? Math.min(0.02, Math.max(-0.1, up) + 0.01) : (up - 0.04) * 0.98;
        const off = item.position.minus(bot.entity.position);
        if (++age < PICKUP_DELAY || Math.abs(off.x) > 1.425 || Math.abs(off.z) > 1.425 || off.y < -0.75 || off.y > 2.3) return;
        item.isValid = false;
        delete bot.entities[id];
    });
    return item;
}

/** Fetches the drops round a cell. Returns the ticks it took, or null when it wasn't done within SOON. */
async function fetchRound(t, bot, cell, field = FIELD) {
    let done = false;
    const fetching = collectDrops(bot, field, cell).finally(() => { done = true; });
    t.after(async () => {
        bot.interrupt_code = true;
        bot.pathfinder.setGoal(null);
        await fetching;
        bot.end();
    });
    for (let tick = 1; tick <= SOON; tick++) {
        await bot.tick();
        // The waits between walks go by the real clock.
        await new Promise(resolve => setTimeout(resolve, 10));
        if (done) return tick;
    }
    return null;
}

/** A bot on a field, everything on it cut. */
function farmer(at, field = FIELD) {
    const water = new Set(field.between.map(c => `${c.x},${c.y},${c.z}`));
    const blocks = (x, y, z) => (y > 69 ? 'air' : water.has(`${x},${y},${z}`) ? 'water' : y === 69 && inField(x, z) ? 'farmland' : 'grass_block');
    return pathfinderBot({ blocks, position: new Vec3(...at) });
}

test('a drop first seen in the air is fetched, and the walk to it ends with it in the bag', async t => {
    const bot = farmer([6.5, 69.9375, 1.5]);
    const wheat = dropAt(bot, 7, [3.1, 71.1, -2.1], 0.1);
    const took = await fetchRound(t, bot, { x: 3, y: 69, z: -2 });
    assert.equal(wheat.isValid, false, 'the wheat is in the bag');
    assert.ok(took, `done within ${SOON} ticks; still walking to ${bot.pathfinder.goal?.x}, ${bot.pathfinder.goal?.y}, ${bot.pathfinder.goal?.z}`);
});

test('a drop that hopped up doesn\'t keep the bot from the next one', async t => {
    const bot = farmer([6.5, 69.9375, 1.5]);
    const seed = dropAt(bot, 7, [4.6, 71.1, -1.4], 0.1);
    const wheat = dropAt(bot, 8, [2.1, 70, -3.8]);
    const took = await fetchRound(t, bot, { x: 3, y: 69, z: -2 });
    assert.deepEqual([seed.isValid, wheat.isValid], [false, false], 'both are in the bag');
    assert.ok(took, `done within ${SOON} ticks`);
});

test('a drop at rest is fetched from the farmland and from the grass beside it', async t => {
    for (const [x, y, z] of [[3.4, 69.9375, -1.6], [3.1, 70, -2.4]]) {
        const bot = farmer([6.5, 69.9375, 0.5]);
        const drop = dropAt(bot, 7, [x, y, z]);
        const took = await fetchRound(t, bot, { x: 3, y: 69, z: -2 });
        assert.equal(drop.isValid, false, `the drop at ${x}, ${y}, ${z} is in the bag`);
        assert.ok(took, `done within ${SOON} ticks`);
    }
});

test('a drop that rolls into the field\'s water on the way there is fetched from beside the water', async t => {
    const bot = farmer([3.5, 69.9375, 0.5], WATERED);
    let wet = false;
    bot.on('physicsTick', () => { wet ||= bot.entity.isInWater; });
    const carrot = dropAt(bot, 7, [5.8, 70.6, 0.4], 0.1, { drift: 1 });
    const took = await fetchRound(t, bot, { x: 5, y: 69, z: 0 }, WATERED);
    assert.equal(carrot.isValid, false, 'the carrot is in the bag');
    assert.ok(took, `done within ${SOON} ticks`);
    assert.equal(wet, false, 'and the bot kept out of the water');
});
