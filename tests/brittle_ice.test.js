// SPDX-License-Identifier: CC0-1.0
// Brittle ice under a bot standing still (src/agent/library/brittle_ice.js): knowing it stands on it, finding
// the nearest floor that holds, and stepping off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureWorld, stubBot } from './helpers/fixture_world.js';
import { onBrittleIce, firmGroundNear, leaveBrittleIce } from '../src/agent/library/brittle_ice.js';

// A stone floor at y 0 with a sheet of brittle ice five blocks square in it, round 0,0, over a crevasse.
function sheet(position = [0.5, 1, 0.5], build = () => {}) {
    const world = fixtureWorld({ min: [-12, -6, -12], max: [12, 6, 12] });
    world.fill('stone', [-12, 0, -12], [12, 0, 12]);
    world.fill('water', [-2, -4, -2], [2, -3, 2]);
    world.fill('brittle_ice', [-2, 0, -2], [2, 0, 2]);
    build(world);
    const bot = stubBot(world, { position });
    bot.entity.onGround = true;
    return { world, bot };
}

test('the bot knows the ice under its feet from the ground beside it, and not in the air', () => {
    assert.equal(onBrittleIce(sheet().bot), true);
    assert.equal(onBrittleIce(sheet([4.5, 1, 0.5]).bot), false, 'on the stone beside the sheet');
    const { bot } = sheet();
    bot.entity.onGround = false;
    assert.equal(onBrittleIce(bot), false, 'in the air over it: nothing is stood on');
});

test('the nearest floor that holds is firm ground, never more ice, water or a cell with something in it', () => {
    const { bot } = sheet([0.5, 1, 0.5], world => {
        world.fill('stone', [3, 1, -1], [3, 2, 1]);      // a wall along part of the east side
        world.set('magma_block', -3, 0, 0);              // and magma just west of the sheet
    });
    const cells = firmGroundNear(bot);
    assert.ok(cells.length > 0);
    for (const cell of cells) {
        const floor = bot.blockAt(cell.offset(0, -1, 0)).name;
        assert.ok(floor === 'stone', `${cell}: on ${floor}`);
        assert.equal(bot.blockAt(cell).boundingBox, 'empty', `${cell}: a cell a body fits in`);
    }
    const first = cells[0];
    assert.equal(Math.max(Math.abs(first.x), Math.abs(first.z)), 3, `the nearest is at the sheet's edge: ${first}`);
    assert.ok(!cells.some(cell => cell.x === -3 && cell.y === 1 && cell.z === 0), 'not onto the magma');
});

test('it walks to the nearest that it can reach, and says whether it got off', async () => {
    const { bot } = sheet();
    const tried = [];
    // The first two walks find no way; the third gets there.
    const walk = async (walker, goal) => {
        tried.push(`${goal.x},${goal.y},${goal.z}`);
        if (tried.length < 3) { const error = new Error('no path'); error.name = 'NoPath'; throw error; }
        walker.entity.position.set(goal.x + 0.5, goal.y, goal.z + 0.5);
    };
    assert.equal(await leaveBrittleIce(bot, { walk }), true);
    assert.equal(tried.length, 3);
    assert.equal(onBrittleIce(bot), false);

    // With no floor that holds within reach, or none it gets to, it is still on the ice and says so.
    const stuck = sheet();
    assert.equal(await leaveBrittleIce(stuck.bot, { walk: async () => { const error = new Error('no path'); error.name = 'NoPath'; throw error; } }), false);
    // Any other failure of the walk is not swallowed.
    await assert.rejects(leaveBrittleIce(sheet().bot, { walk: async () => { throw new Error('boom'); } }), /boom/);
});
