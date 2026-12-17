// SPDX-License-Identifier: CC0-1.0
// The order of what stands in the way of the bot's hands, with the modules' own pieces together on one bot:
// a dig is weighed for whose block it is, then for reach, and only then is the head turned to it; whoever
// watches the bot's opens is told how each one ended; a hit uses up a player's leave to hunt only once it goes
// out; and the gate closer hears only of a click nothing refused. The pieces are attached in the opposite order here: where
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
import { guardAttacks, guardBot, guardGates, guardHazards } from '../../src/agent/neighbor/enforce.js';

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

/**
 * A bot with fair play's reach guard and good neighbor's rules for mobs, hazards and gates. Good neighbor's
 * pieces go on first and in the order its setup makes them (neighbor/install.js: gates, then hazards), so where
 * each stands is the bands' doing alone.
 */
function handsScene(build, { entities = [] } = {}) {
    const world = fixtureWorld({ min: [-16, -4, -16], max: [16, 16, 16] });
    world.fill('stone', [-16, 0, -16], [16, 0, 16]);
    build(world);
    const bot = stubBot(world, { entities });
    const sent = [], struck = [], closer = [];
    bot.attack = entity => { sent.push(['attack', entity.name]); };
    bot.activateBlock = async block => { sent.push(['click', block.name]); };
    const policy = resolvePolicy({ fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });
    const perception = createPerception({ bot, rules: policy, ...NO_BUDGETS });
    const reach = createReachGuard({ policy, getPerception: () => perception, getRegistry: () => bot.registry });
    // A villager is to be left alone; any other mob may be hit, and each hit that lands uses up a leave.
    const mobRule = {
        refusal: entity => (entity.name === 'villager' ? { who: 'the villager', text: 'it is a villager', hint: 'Leave it be.', why: 'villager' } : null),
        struck: entity => struck.push(entity.name),
    };
    // Fire is kept from the planks, as hazards.js would keep it from someone's build.
    const hazardRule = {
        refusal: (_item, position) => (bot.blockAt(new Vec3(position.x, position.y, position.z))?.name === 'oak_planks'
            ? { why: 'built', text: 'it would set someone\'s build alight', hint: 'Put it away.' } : null),
        takesClick: () => false,
    };
    const gateCloser = {
        beforeClick: position => { closer.push(['before', position.x]); return { click: true, opening: false }; },
        afterClick: position => { closer.push(['after', position.x]); },
        addClosingSteps: () => 0, endWalk: () => {},
    };
    let deciding = true;
    attach(bot, ctx => { guardGates(ctx, gateCloser); guardHazards(ctx, hazardRule); guardAttacks(ctx, mobRule); });
    attach(bot, ctx => guardReach(ctx, reach, { deciding: () => deciding }));
    return {
        bot, sent, struck, closer,
        block: (x, y, z) => bot.blockAt(new Vec3(x, y, z)),
        setDeciding: value => { deciding = value; },
    };
}

test('a hit refused for reach, or not made, uses up no leave to hunt; one that goes out uses up one', () => {
    const far = { id: 5, name: 'cow', type: 'animal', position: new Vec3(-5.5, 1, 0.5), height: 1.4, width: 0.9 };
    const near = { id: 6, name: 'pig', type: 'animal', position: new Vec3(0.5, 1, 2.5), height: 0.9, width: 0.9 };
    const villager = { id: 7, name: 'villager', type: 'mob', position: new Vec3(-6.5, 1, 0.5), height: 1.95, width: 0.6 };
    const { bot, sent, struck, setDeciding } = handsScene(() => {}, { entities: [far, near, villager] });
    assert.throws(() => bot.attack(villager), error => error.code === 'good_neighbor', 'whose it is comes before how far it is');
    assert.throws(() => bot.attack(far), error => error.code === 'fair_play_reach');
    setDeciding(false); // the combat plugin's own swing, which is just not made out of reach
    assert.equal(bot.attack(far), undefined);
    assert.deepEqual(struck, [], 'no swing went out, and no leave was used up');
    setDeciding(true);
    bot.attack(near);
    assert.deepEqual(sent, [['attack', 'pig']]);
    assert.deepEqual(struck, ['pig']);
});

test('a click refused for a hazard or for reach is never told to the gate closer; one that is made is', async () => {
    const { bot, sent, closer, block } = handsScene(w => {
        w.set('oak_planks', 2, 1, 0);  // someone's build, close by
        w.set('oak_log', 9, 1, 0);     // out of reach
        w.set('oak_log', -2, 1, 0);    // close by
    });
    bot.heldItem = { name: 'flint_and_steel' };
    assert.throws(() => bot.activateBlock(block(2, 1, 0)), error => error.code === 'good_neighbor');
    bot.heldItem = null;
    await assert.rejects(bot.activateBlock(block(9, 1, 0)), error => error.code === 'fair_play_reach');
    assert.deepEqual(closer, [], 'the steps the route planned are as they were');
    await bot.activateBlock(block(-2, 1, 0));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(closer, [['before', -2], ['after', -2]]);
    assert.deepEqual(sent, [['click', 'oak_log']]);
});
