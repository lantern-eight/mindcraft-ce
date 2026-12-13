// SPDX-License-Identifier: CC0-1.0
// The order of what stands in the way of the bot's hands, with the modules' own pieces together on one bot:
// a dig is weighed for whose block it is, then for reach, and only then is the head turned to it; and whoever
// watches the bot's opens is told how each one ended. The pieces are attached in the opposite order here: where
// each stands is the pipeline's to say (src/agent/body/points.js), not the order they came in.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { attach } from '../helpers/attach.js';
import { OPEN_BLOCK } from '../../src/agent/body/points.js';
import { createPerception } from '../../src/agent/perception/perception.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { createReachGuard, guardReach } from '../../src/agent/fairplay/reach_guard.js';
import { aimDigs } from '../../src/agent/fairplay/dig_aim.js';
import { guardBot } from '../../src/agent/neighbor/enforce.js';

/** A bot on a stone floor with fair play's dig aim and reach guard and good neighbor's protection, attached innermost first. */
function scene(build) {
    const world = fixtureWorld({ min: [-16, -4, -16], max: [16, 16, 16] });
    world.fill('stone', [-16, 0, -16], [16, 0, 16]);
    build(world);
    const bot = stubBot(world);
    const sent = [];
    // As mineflayer digs: a turn to the block, unless it is told the crosshair is on it already, then the dig.
    bot.dig = async (block, forceLook) => {
        if (forceLook !== 'ignore') await bot.lookAt(block.position.offset(0.5, 0.5, 0.5));
        sent.push(['dig', block.name]);
    };
    bot.openBlock = async block => { sent.push(['open', block.name]); return { of: block.name }; };
    const policy = resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });
    const perception = createPerception({ bot, rules: policy, ...NO_BUDGETS });
    const reach = createReachGuard({ policy, getPerception: () => perception, getRegistry: () => bot.registry });
    // Planks are someone's build, as protect.js would find of them.
    const protector = { refusal: block => (block.name === 'oak_planks' ? { why: 'built', text: 'oak_planks isn\'t natural ground' } : null) };
    attach(bot, aimDigs);
    attach(bot, ctx => guardReach(ctx, reach, { deciding: () => true }));
    attach(bot, ctx => guardBot(ctx, protector));
    return { bot, sent, block: (x, y, z) => bot.blockAt(new Vec3(x, y, z)) };
}

test('a dig of someone\'s block is refused before the bot turns to it or weighs its reach', async () => {
    const { bot, sent, block } = scene(w => {
        w.set('oak_planks', 2, 1, 0);  // close by, in plain view
        w.set('oak_planks', 9, 1, 0);  // and out of reach
    });
    await assert.rejects(bot.dig(block(2, 1, 0), true), error => error.code === 'good_neighbor');
    await assert.rejects(bot.dig(block(9, 1, 0), true), error => error.code === 'good_neighbor', 'whose it is comes before how far it is');
    assert.equal(bot.looks, 0, 'the head never turned');
    assert.deepEqual(sent, []);
});

test('a dig out of reach is refused before the bot aims at the block', async () => {
    const { bot, sent, block } = scene(w => w.set('oak_log', 9, 1, 0));
    await assert.rejects(bot.dig(block(9, 1, 0), true), error => error.code === 'fair_play_reach');
    assert.equal(bot.looks, 0, 'no crosshair is put on a block the hands can\'t get to');
    assert.deepEqual(sent, []);
});

test('a dig that may be made turns the head once, then is made', async () => {
    const { bot, sent, block } = scene(w => w.set('oak_log', 2, 1, 0));
    await bot.dig(block(2, 1, 0), true);
    assert.equal(bot.looks, 1);
    assert.deepEqual(sent, [['dig', 'oak_log']]);
});

test('who watches the bot\'s opens is told of each one and how it ended, and gets the window of one that was made', async () => {
    const { bot, sent, block } = scene(w => {
        w.set('chest', 2, 1, 0);       // in view
        w.fill('stone', [-2, 1, -2], [-2, 4, 2]);
        w.set('chest', -3, 1, 0);      // behind a wall
    });
    const seen = [];
    attach(bot, ctx => ctx.observe(OPEN_BLOCK, ({ outcome, args, result }) => seen.push([outcome, args[0].position.x, result?.of ?? null])));
    await assert.rejects(bot.openBlock(block(-3, 1, 0)), error => error.code === 'fair_play_reach');
    assert.deepEqual(await bot.openBlock(block(2, 1, 0)), { of: 'chest' });
    assert.deepEqual(seen, [['threw', -3, null], ['done', 2, 'chest']]);
    assert.deepEqual(sent, [['open', 'chest']], 'only the open that was made reached the server');
});
