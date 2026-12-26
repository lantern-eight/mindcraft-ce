// SPDX-License-Identifier: CC0-1.0
// The good-neighbor rules set up afresh while the bot plays: what a player let it do, and what it placed itself, holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { loadGameData } from '../helpers/game_data.js';

await loadGameData();
const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');

test('a grant and the blocks the bot placed outlast a change of the rules', () => {
    const world = fixtureWorld();
    world.fill('grass_block', [-8, 0, -8], [12, 0, 12]);
    for (const x of [3, 4, 5]) world.set('oak_planks', x, 1, 0);
    const bot = walkerBot(world, { position: [0.5, 1, 0.5] });
    const agent = { bot, name: 'Bot' };
    const plank = x => ({ name: 'oak_planks', position: new Vec3(x, 1, 0) });
    const setUp = () => installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: true, protect_animals: true } } });
    let rules = setUp();
    assert.ok(rules.protector.refusal(plank(3)));
    rules.grants.grant({ min: { x: 3, y: 1, z: 0 }, max: { x: 3, y: 1, z: 0 } }, 'Steve');
    bot.pathfinder.isBuilding = () => true; // the pathfinder's own, to be taken down again
    for (const x of [4, 5]) bot.emit('blockPlaced', null, plank(x));
    bot.pathfinder.isBuilding = () => false;
    assert.equal(rules.protector.refusal(plank(4)), null);
    rules.stop();
    // While the rules were off someone put a block of their own where one of the bot's was.
    world.set('birch_planks', 5, 1, 0);
    rules = setUp();
    assert.equal(rules.protector.refusal(plank(3)), null, 'what Steve let it break');
    assert.equal(rules.protector.refusal(plank(4)), null, 'what it placed itself');
    assert.ok(rules.protector.refusal({ name: 'birch_planks', position: new Vec3(5, 1, 0) }), 'and what is someone\'s now');
    rules.stop();
});
