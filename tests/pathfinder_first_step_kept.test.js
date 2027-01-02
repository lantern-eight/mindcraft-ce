// SPDX-License-Identifier: CC0-1.0
// A search that takes more than a tick hands over its route to a bot that may have moved on meanwhile, so the route begins at
// the step nearest to the bot. A step up is not left out for that, nor the one a jump leaves from: from where the bot is there
// is no way to what comes after it, however near that is. It kept jumping at it from below until its route was given up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

/** Sends a bot to a place by a search that takes many ticks. Answers where each of its routes began and where the bot was then, how often it got stuck, and where it has been. */
async function walk(t, blocks, from, to) {
    const bot = pathfinderBot({ blocks, position: from });
    t.after(() => bot.end());
    const movements = new pf.Movements(bot);
    Object.assign(movements, { canDig: false, allow1by1towers: false, scafoldingBlocks: [] });
    bot.pathfinder.setMovements(movements);
    bot.pathfinder.tickTimeout = 0.2;
    const began = [], been = [];
    let stuck = 0;
    bot.on('path_update', ({ path: [first] }) => { if (first) began.push({ at: bot.entity.position.clone(), step: `${new Vec3(first.x, first.y, first.z).floored()}` }); });
    bot.on('path_reset', why => { if (why === 'stuck') stuck++; });
    bot.pathfinder.setGoal(new pf.goals.GoalBlock(to.x, to.y, to.z));
    for (let tick = 0; tick < 400 && bot.pathfinder.goal; tick++) {
        been.push(bot.entity.position.clone());
        await bot.tick();
    }
    return { arrived: !bot.pathfinder.goal, began, stuck, been };
}

// Two pillars side by side, the far one a block higher, and from that one a jump over a chasm.
const pillars = (x, y, z) => {
    if (x === 0 && z === 0) return y <= 63 ? 'stone' : 'air';
    if (x === -1 && z === 0) return y <= 64 ? 'stone' : 'air';
    if (x === -1 && z <= -4) return y <= 63 ? 'stone' : 'air';
    return 'air';
};
for (const [x, z] of [[0.5, 0.9], [0.5, 0.5], [0.43, 0.3]]) {
    test(`from ${x}, ${z} on the low pillar, the bot goes up on the high one before it jumps on`, async t => {
        const { arrived, began, stuck } = await walk(t, pillars, new Vec3(x, 64, z), new Vec3(-1, 64, -14));
        assert.deepEqual({ arrived, stuck }, { arrived: true, stuck: 0 });
        const up = began.findIndex(({ at }) => at.x < 0 && at.y >= 65), before = began.slice(0, up < 0 ? undefined : up);
        assert.ok(before.length > 1, 'the search goes on for more than a tick');
        assert.deepEqual([...new Set(before.map(({ step }) => step))], ['(-1, 65, 0)']);
    });
}

test('a bot at the near edge of the block a jump leaves from is not sent back to the middle of it', async t => {
    const gap = (x, y, z) => x === 0 && y <= 63 && (z >= -1 || z <= -5) ? 'stone' : 'air';
    for (const z of [-0.5, -0.7, -0.9]) {
        const { arrived, stuck, been } = await walk(t, gap, new Vec3(0.5, 64, z), new Vec3(0, 64, -12));
        assert.deepEqual({ arrived, stuck }, { arrived: true, stuck: 0 }, `from ${z}`);
        const back = Math.max(...been.slice(1).map((at, i) => at.z - Math.min(...been.slice(0, i + 1).map(before => before.z))));
        assert.ok(back < 0.1, `from ${z} it went back ${back}`);
    }
});

test('a bot already past a ridge is not sent back up on it', async t => {
    const ridge = (x, y, z) => x >= 0 && x <= 1 && y <= (z === 0 ? 64 : 63) ? 'stone' : 'air';
    const { arrived, stuck, been } = await walk(t, ridge, new Vec3(0.5, 64, -0.4), new Vec3(0, 64, -12));
    assert.deepEqual({ arrived, stuck }, { arrived: true, stuck: 0 });
    assert.ok(Math.max(...been.map(at => at.y)) < 64.1);
});
