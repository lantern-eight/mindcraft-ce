// SPDX-License-Identifier: CC0-1.0
// Up a ladder through a shut trapdoor, on the stand-in bot's real physics: the walk clicks the hatch open, climbs
// through it and steps out onto the floor beside it, and digs nothing. A trapdoor open over a ladder facing the
// same way is climbed like the ladder, in the game since 1.9; the physics has to know it for the version played,
// or the bot climbs to the top rung and falls back, every time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

const require = createRequire(import.meta.url);

// A stone floor at 69, a ladder on the south wall of a one-block shaft at (0, 0), up through a ceiling of stone
// at 72, with an oak trapdoor shut in the ceiling over the ladder, and the room's floor on top of it.
const shaft = (x, y, z) => {
    if (y <= 69) return 'stone';
    if (z === 1 && y <= 72) return 'stone';
    if (x === 0 && z === 0) return y <= 71 ? 'ladder' : 'air';
    return y === 72 ? 'stone' : y < 72 ? 'stone' : 'air';
};

test('a shut hatch over a ladder is clicked open and climbed through, not dug', async t => {
    const bot = pathfinderBot({ blocks: shaft, position: new Vec3(0.5, 70, 0.5) });
    t.after(() => bot.end());
    const Block = require('prismarine-block')(bot.registry);
    const hatch = open => Block.fromProperties('oak_trapdoor', { facing: 'north', half: 'top', open, powered: false, waterlogged: false }, 0).stateId;
    const ladder = Block.fromProperties('ladder', { facing: 'north', waterlogged: false }, 0).stateId;
    for (const y of [70, 71]) bot.world.setBlockStateId(new Vec3(0, y, 0), ladder);
    bot.world.setBlockStateId(new Vec3(0, 72, 0), hatch(false));
    const clicked = [];
    bot.activateBlock = block => {
        clicked.push(block.position.toString());
        bot.world.setBlockStateId(block.position, hatch(true));
        return Promise.resolve();
    };
    bot.pathfinder.setGoal(new pf.goals.GoalBlock(2, 73, 0));
    for (let tick = 0; tick < 400 && !bot.entity.position.floored().equals(new Vec3(2, 73, 0)); tick++) await bot.tick();
    assert.deepEqual(clicked, ['(0, 72, 0)']);
    assert.equal(bot.requests.filter(r => r.kind === 'dig').length, 0, 'nothing dug');
    assert.deepEqual(bot.entity.position.floored(), new Vec3(2, 73, 0), `the bot got up into the room (at ${bot.entity.position})`);
});
