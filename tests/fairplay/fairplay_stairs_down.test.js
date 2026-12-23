// SPDX-License-Identifier: CC0-1.0
// Under fair play digDown digs a staircase (the DIG_DOWN_STAIRS slot, library/points.js): Mindcraft-CE's staircase
// toward a goal far below (tests/dig_down_staircase.test.js), aimed `distance` blocks down and as far ahead the
// way the bot faces. Each block the bot will stand on is in view before it steps onto it, so it never learns of
// what is under the floor where a shaft would have gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureWorld, NO_BUDGETS } from '../helpers/fixture_world.js';
import { diggingBot, loadGameData } from '../helpers/digging_bot.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { DIG_DOWN_STAIRS } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';
import { fairQueries, registerFairPlay, unregisterFairPlay } from '../../src/agent/fairplay/fair_queries.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { ask } from '../../src/agent/framework/index.js';
import { digDown } from '../../src/agent/library/skills.js';

// Solid stone up to y 20, open air over it, and the bot standing on top facing `yaw`.
function minerOnRock(t, { yaw = 0, items = ['diamond_pickaxe'], fair = true } = {}) {
    loadGameData();
    const world = fixtureWorld({ min: [-10, -6, -10], max: [10, 30, 10] });
    world.fill('stone', [-10, -6, -10], [10, 20, 10]);
    const bot = diggingBot(world, { position: [0.5, 21, 0.5], items });
    bot.entity.yaw = yaw;
    if (fair) {
        // As fair play answers for the bot: its world queries, and the staircase.
        const policy = resolvePolicy({ fair_play: 'strict' });
        const perception = createPerception({ bot, rules: policy, getStateId: (x, y, z) => world.getStateId(x, y, z), ...NO_BUDGETS });
        registerFairPlay(bot, { perception, policy });
        answer(bot, WORLD_QUERIES, fairQueries);
        answer(bot, DIG_DOWN_STAIRS, true);
        t.after(() => { answer(bot, WORLD_QUERIES, null); answer(bot, DIG_DOWN_STAIRS, null); unregisterFairPlay(bot); });
    }
    return { world, bot };
}

test('facing north, the staircase goes north, and all the way down', async t => {
    const { bot } = minerOnRock(t, { yaw: 0 });
    assert.equal(await digDown(bot, 3), true, bot.output);
    assert.equal(Math.floor(bot.entity.position.y), 18);
    assert.ok(Math.floor(bot.entity.position.z) < 0, `went north, to z ${bot.entity.position.z}`);
    assert.match(bot.output, /Dug down 3 blocks/);
});

test('facing east, it goes east', async t => {
    const { bot } = minerOnRock(t, { yaw: -Math.PI / 2 });
    assert.equal(await digDown(bot, 4), true, bot.output);
    assert.equal(Math.floor(bot.entity.position.y), 17);
    assert.ok(Math.floor(bot.entity.position.x) > 0, `went east, to x ${bot.entity.position.x}`);
});

test('lava sealed under where a shaft would have gone is never opened onto, nor named', async t => {
    const { world, bot } = minerOnRock(t, { yaw: -Math.PI / 2 });
    world.set('lava', 0, 18, 0); // three blocks under the bot's feet
    assert.equal(await digDown(bot, 4), true, bot.output);
    assert.equal(world.nameAt(0, 18, 0), 'lava');
    assert.ok(!bot.dug.some(d => d.endsWith('@0,19,0')), 'the block over the lava was left alone');
    assert.doesNotMatch(bot.output, /lava/);
});

test('with no tool for the stone, it stops and says why', async t => {
    const { bot } = minerOnRock(t, { items: [] });
    assert.equal(await digDown(bot, 3), false);
    assert.match(bot.output, /no tool that can mine stone/);
});

test('with no answer, digDown is the stock shaft straight down', async t => {
    const { bot } = minerOnRock(t, { fair: false });
    // The stock way digs through breakBlockAt: the pickaxe in hand (the stand-in's equip does nothing), at once.
    bot.heldItem = bot.inventory.items()[0];
    bot.digTime = () => 0;
    assert.equal(ask(bot, DIG_DOWN_STAIRS), false);
    assert.equal(await digDown(bot, 3), true, bot.output);
    assert.equal(Math.floor(bot.entity.position.x), 0);
    assert.equal(Math.floor(bot.entity.position.z), 0);
    assert.equal(Math.floor(bot.entity.position.y), 18);
});
