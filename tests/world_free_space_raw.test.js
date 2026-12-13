// SPDX-License-Identifier: CC0-1.0
// world.getNearestFreeSpace on the raw path: no provider installed, so the search is the bot's own findBlocks and
// the blocks are the game's, with the drops and hardness its data gives them. The floor a spot needs is judged
// from those, so this checks them on real blocks: ground a player could dig up counts, bedrock and air don't.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import * as world from '../src/agent/library/world.js';
import { setWorldQueries } from '../src/agent/library/world_queries.js';
import { fixtureWorld, stubBot } from './helpers/fixture_world.js';

/** A bot in a fixture world whose findBlocks looks at every cell in reach, air too, nearest first, as mineflayer's does. */
function rawBot(fixture, position) {
    const bot = stubBot(fixture, { position });
    bot.entity.width = 0.6;
    bot.findBlocks = ({ matching, maxDistance = 16, count = 1 }) => {
        const origin = bot.entity.position.floored(), reach = Math.ceil(maxDistance), found = [];
        for (let x = -reach; x <= reach; x++) for (let y = -reach; y <= reach; y++) for (let z = -reach; z <= reach; z++) {
            const cell = origin.offset(x, y, z);
            if (cell.distanceTo(origin) > maxDistance) continue;
            const block = bot.blockAt(cell);
            if (block && matching(block)) found.push(cell);
        }
        return found.sort((a, b) => a.distanceTo(origin) - b.distanceTo(origin)).slice(0, count);
    };
    return bot;
}

test('on the raw path, a free space is air over ground that can be dug up, on the game\'s own blocks', () => {
    setWorldQueries(null);
    const fixture = fixtureWorld({ min: [-8, 60, -8], max: [8, 70, 8] });
    // A floor of bedrock at y 63, with one cell of dirt in it and a hole beside that.
    fixture.fill('bedrock', [-8, 63, -8], [8, 63, 8]);
    fixture.set('dirt', 3, 63, 0);
    fixture.set('air', 2, 63, 0);
    const bot = rawBot(fixture, [0.5, 64, 0.5]);
    assert.deepEqual(world.getNearestFreeSpace(bot, 1, 6), new Vec3(3, 64, 0), 'over the dirt: not over bedrock, and not over the hole');
    assert.equal(world.getNearestFreeSpace(bot, 2, 6), undefined, 'no 2x2 of such ground');
    for (const [x, z] of [[3, 1], [4, 0], [4, 1]]) fixture.set('stone', x, 63, z);
    assert.deepEqual(world.getNearestFreeSpace(bot, 2, 6), new Vec3(3, 64, 0), 'a 2x2 once its four cells have ground');
});

test('on the raw path, the air the bot stands in is not free', () => {
    setWorldQueries(null);
    const fixture = fixtureWorld({ min: [-8, 60, -8], max: [8, 70, 8] });
    fixture.fill('grass_block', [-8, 63, -8], [8, 63, 8]);
    const bot = rawBot(fixture, [0.5, 64, 0.5]);
    const spot = world.getNearestFreeSpace(bot, 1, 6);
    assert.ok(spot, 'a spot on the grass');
    assert.equal(spot.y, 64);
    assert.notDeepEqual([spot.x, spot.z], [0, 0], 'not the cell at its feet');
    assert.equal(Math.abs(spot.x) + Math.abs(spot.z), 1, 'the nearest cell beside it');
});
