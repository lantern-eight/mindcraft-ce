// SPDX-License-Identifier: CC0-1.0
// The building tools and a block the bot only remembers. World memory keeps an ordinary block by its name, not its
// state, so out of view a stair is known to be a stair and not which way it faces: the tools say that, and never
// give the block's default state as what the bot saw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { fairQueries, registerFairPlay, unregisterFairPlay } from '../../src/agent/fairplay/fair_queries.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { createRecorder } from '../../src/agent/memory/recorder.js';
import { blockSnapshot, inspectBuilding } from '../../src/agent/commands/tools/block_state.js';
import PlaceBlockAtTool from '../../src/agent/commands/tools/stateful_place_block.js';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { tempDir } from '../helpers/temp_dir.js';
import { answer } from '../helpers/slots.js';

const ALL_ROUND = resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });

// A stone floor, a stair facing east and a block of stone in the open, and a wall to stand behind.
function setup(t) {
    const world = fixtureWorld({ min: [-24, -4, -24], max: [24, 24, 24] });
    world.fill('stone', [-24, 0, -24], [24, 0, 24]);
    world.set('oak_stairs', 6, 1, 0, { facing: 'east' });
    world.set('stone', 4, 1, 0);
    world.fill('stone', [2, 1, 3], [8, 5, 8]);
    const bot = stubBot(world);
    bot.modes = { isOn: () => false };
    const now = () => 1_000_000;
    let recorder = null;
    const memory = openMemory({ baseDir: tempDir('block-tools-memory-'), scope: 'test', now, canWalkStraight: (a, b) => recorder.canWalkStraight(a, b) });
    recorder = createRecorder({ bot, memory, now, tickBudgetMs: Infinity });
    const perception = createPerception({ bot, rules: ALL_ROUND, memory: recorder.view, now, ...NO_BUDGETS });
    recorder.attach(perception);
    registerFairPlay(bot, { perception, policy: ALL_ROUND });
    // Every search is fair play's for this bot, as fair play answers the slot at the first spawn.
    answer(bot, WORLD_QUERIES, fairQueries);
    t.after(() => unregisterFairPlay(bot));
    return { bot, perception, world };
}

test('a stair in view is read with its facing; remembered from behind a wall, it is a stair whose state is not seen', t => {
    const { bot, perception } = setup(t);
    const stair = new Vec3(6, 1, 0);
    assert.equal(perception.blockAt(stair).name, 'oak_stairs', 'seen, and so remembered');
    assert.equal(blockSnapshot(bot, stair).properties.facing, 'east');
    assert.equal(blockSnapshot(bot, stair).stateSeen, undefined);
    assert.equal(perception.blockAt(new Vec3(4, 1, 0)).name, 'stone');
    bot.moveTo(6.5, 1, 10.5);
    const remembered = blockSnapshot(bot, stair);
    assert.deepEqual([remembered.loaded, remembered.name], [true, 'oak_stairs'], 'still known to be a stair');
    assert.deepEqual(remembered.properties, {}, 'and not as facing north, the default the bot never saw');
    assert.equal(remembered.stateSeen, false);
    const stone = blockSnapshot(bot, new Vec3(4, 1, 0));
    assert.deepEqual([stone.name, stone.stateSeen], ['stone', undefined], 'a block with no state has none to miss');
});

test('placeBlockAt does not call a remembered stair facing the default way already in place', async t => {
    const { bot, perception } = setup(t);
    perception.blockAt(new Vec3(6, 1, 0));
    bot.moveTo(6.5, 1, 10.5);
    const agent = { bot, actions: { runAction: () => { throw new Error('nothing is placed'); } } };
    const result = await new PlaceBlockAtTool().execute(agent, 'oak_stairs', 6, 1, 0, 'bottom', { facing: 'north' });
    assert.equal(result.status, 'failed', result.text);
    assert.equal(result.code, 'unseen');
    assert.match(result.text, /remembered .* but not which way it is set/);
});

test('inspectBuilding says of a remembered stair that its state is not seen, as inspectBlock does', async t => {
    const { bot, perception } = setup(t);
    perception.blockAt(new Vec3(6, 1, 0));
    bot.moveTo(6.5, 1, 10.5);
    const data = JSON.parse(await inspectBuilding.execute({ bot }, 6, 1, 0, 6, 1, 0, 'summary'));
    const stairs = data.palette.filter(entry => entry.name === 'oak_stairs');
    assert.deepEqual(stairs.map(({ properties, stateSeen }) => ({ properties, stateSeen })), [{ properties: {}, stateSeen: false }]);
});

test('a remembered crop is said to have a state not seen, though perception gives it no properties', t => {
    const { bot, perception, world } = setup(t);
    const wheat = new Vec3(5, 1, 1);
    world.set('wheat', wheat.x, wheat.y, wheat.z, { age: 7 });
    assert.equal(perception.blockAt(wheat)?.name, 'wheat', 'seen, and so remembered');
    bot.moveTo(6.5, 1, 10.5);
    const remembered = blockSnapshot(bot, wheat);
    assert.deepEqual([remembered.name, remembered.properties, remembered.stateSeen], ['wheat', {}, false]);
});
