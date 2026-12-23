// SPDX-License-Identifier: CC0-1.0
// The solid blocks that are no ground (src/agent/library/no_ground.js): one list, by Java's names, that holds on
// Bedrock Edition too, where a magma block is named `magma`; and the skills that go by it.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import registryFactory from 'prismarine-registry';
import { fixtureWorld } from './helpers/fixture_world.js';
import { diggingBot, loadGameData } from './helpers/digging_bot.js';
import { BEDROCK_VERSION } from './helpers/game_version.js';
import { isNoGround } from '../src/agent/library/no_ground.js';
import { goToPosition, escapeLava, useToolOnBlock } from '../src/agent/library/skills.js';

// A bot whose world gives a magma block Bedrock's name, as a bot on that edition reads it.
function onBedrock(bot) {
    const blockAt = bot.blockAt.bind(bot);
    bot.blockAt = pos => {
        const block = blockAt(pos);
        if (block?.name === 'magma_block') block.name = 'magma';
        return block;
    };
    const { registry } = bot;
    bot.registry = Object.create(registry, { version: { value: { type: 'bedrock', minecraftVersion: BEDROCK_VERSION } } });
    return bot;
}

test('what hurts or drops whoever stands on it is no ground, under either edition\'s name for it', () => {
    loadGameData();
    const java = { registry: null }, bedrock = { registry: registryFactory(`bedrock_${BEDROCK_VERSION}`) };
    for (const name of ['magma_block', 'cactus', 'campfire', 'soul_campfire', 'pointed_dripstone', 'sulfur_spike', 'icicle', 'brittle_ice'])
        assert.equal(isNoGround(java, { name }), true, name);
    for (const name of ['magma', 'cactus', 'campfire', 'soul_campfire', 'pointed_dripstone', 'sulfur_spike', 'icicle', 'brittle_ice'])
        assert.equal(isNoGround(bedrock, { name }), true, `${name} on Bedrock`);
    for (const bot of [java, bedrock]) {
        assert.equal(isNoGround(bot, { name: 'stone' }), false);
        assert.equal(isNoGround(bot, null), false, 'no block at all is for the caller to judge');
    }
});

test('on Bedrock a staircase takes no step down onto a magma block', async () => {
    // A cave one block high in the rock, floored with magma, under where the stairs come through.
    loadGameData();
    const world = fixtureWorld({ min: [-6, -6, -6], max: [14, 30, 6] });
    world.fill('stone', [-6, -6, -6], [14, 20, 6]);
    world.fill('air', [2, 14, -4], [12, 15, 4]).fill('magma_block', [2, 13, -4], [12, 13, 4]);
    const bot = onBedrock(diggingBot(world, { position: [0.5, 21, 0.5], items: ['diamond_pickaxe'] }));
    const stoodOn = new Set();
    const setControlState = bot.setControlState;
    bot.setControlState = (control, on) => {
        setControlState(control, on);
        const feet = bot.entity.position.floored();
        stoodOn.add(world.nameAt(feet.x, feet.y - 1, feet.z));
    };
    await goToPosition(bot, 6, 0, 0, 1);
    assert.ok(!stoodOn.has('magma_block'), `stood on ${[...stoodOn].join(', ')}: ${bot.output}`);
});

test('on Bedrock a bot climbing out of lava makes for a ledge that is not magma', async () => {
    loadGameData();
    const world = fixtureWorld({ min: [-6, 0, -6], max: [6, 10, 6] });
    // A trench of lava with the bot in it: magma a step to the east, stone two steps to the west.
    world.fill('stone', [-6, 0, -6], [6, 4, 6]).fill('lava', [-1, 4, 0], [0, 4, 0]).fill('magma_block', [1, 4, -6], [6, 4, 6]);
    world.fill('magma_block', [-1, 4, -6], [0, 4, -1]).fill('magma_block', [-1, 4, 1], [0, 4, 6]);
    const bot = onBedrock(diggingBot(world, { position: [0.5, 4, 0.5] }));
    let aimedAt = null;
    bot.lookAt = async point => { aimedAt ??= point; };
    bot.setControlState = () => {};
    await escapeLava(bot, 150);
    assert.ok(aimedAt, 'it made for somewhere');
    assert.equal(world.nameAt(Math.floor(aimedAt.x), Math.floor(aimedAt.y) - 1, Math.floor(aimedAt.z)), 'stone', `it made for ${aimedAt}`);
});

test('on Bedrock a bucket is not filled from a stand on magma', async () => {
    loadGameData();
    const world = fixtureWorld({ min: [-8, 0, -8], max: [20, 12, 8] });
    // A spring in a floor of magma, with stone from two blocks off: nearer is better, but not on magma.
    world.fill('stone', [-8, 0, -8], [20, 4, 8]).fill('magma_block', [-2, 4, -2], [2, 4, 2]).set('water', 0, 4, 0);
    const goals = [];
    const bot = onBedrock(diggingBot(world, { position: [16.5, 5, 0.5], items: ['bucket'], onGoto: (_, goal) => { goals.push(goal); return Promise.resolve(); } }));
    await useToolOnBlock(bot, 'bucket', bot.blockAt(new Vec3(0, 4, 0)));
    assert.ok(goals.length > 0, `it walked to a place to stand: ${bot.output}`);
    for (const goal of goals) assert.equal(world.nameAt(Math.floor(goal.x), Math.floor(goal.y) - 1, Math.floor(goal.z)), 'stone', `it went to ${goal.x}, ${goal.y}, ${goal.z}`);
});
