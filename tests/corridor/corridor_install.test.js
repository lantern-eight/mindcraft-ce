// SPDX-License-Identifier: CC0-1.0
// This fork's routing: fair legs over what the bot may know, and corridors on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fixtureWorld, NO_BUDGETS } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { fairLegsOf } from '../../src/agent/legs/fair_legs.js';
import { installRouting } from '../../src/agent/corridor/install.js';
import { installFairPlay } from '../../src/agent/fairplay/install.js';
import { initModes } from '../../src/agent/modes.js';

/** A bot on a stone floor, with a diamond block shut inside the stone where no player could see it. */
function setUp(profile) {
    const world = fixtureWorld({ min: [-16, -4, -16], max: [16, 8, 16] });
    world.fill('stone', [-16, -3, -16], [16, 0, 16]);
    world.fill('diamond_block', [4, -2, 4], [4, -2, 4]);
    const bot = walkerBot(world, { position: [0.5, 1, 0.5] });
    const agent = { name: 'Walker', bot, prompter: { profile } };
    return { agent, bot };
}

test('with fair play off, the bot walks on legs that plan over every loaded block, and long walks go by corridor', () => {
    const { agent, bot } = setUp({ fair_play: 'off', corridors: true });
    const handle = installRouting(agent);
    assert.ok(handle, 'installed');
    assert.equal(agent.routing, handle);
    assert.ok(fairLegsOf(bot), 'the bot has legs');
    assert.deepEqual(handle.corridors, { heights: true, farView: true, handBack: true });
    // Nothing is hidden from a bot with fair play off: the legs are told of the block inside the stone.
    assert.equal(handle.perception.believedAt(4, -2, 4)?.name, 'diamond_block');
    bot.emit('end');
});

/** The same bot as an agent fair play can be set up on, which it is, under the settings given. */
function setUpFair(config) {
    const { agent, bot } = setUp({});
    bot._client = new EventEmitter();
    bot.worldIdentity = 'routing';
    bot.chat = () => {};
    Object.assign(agent, { task: null, openChat: () => {} });
    agent.prompter.getInitModes = () => ({});
    initModes(agent);
    const fair = installFairPlay(agent, { config: { host: 'localhost', port: 1, ...config }, perceptionOptions: NO_BUDGETS });
    return { agent, bot, fair };
}

test('under fair play, the legs plan over what the bot has seen, and long walks go by corridor', () => {
    const { agent, bot, fair } = setUpFair({ fair_play: 'strict', corridors: true });
    const handle = agent.routing;
    assert.ok(handle, 'routing is set up with fair play');
    assert.ok(fairLegsOf(bot), 'the bot has legs');
    assert.equal(fair.legs, fairLegsOf(bot), 'which fair play\'s handle shows');
    assert.equal(handle.perception, fair.perception, 'planning over what fair play perceives');
    assert.deepEqual(handle.corridors, { heights: true, farView: true, handBack: true });
    // The block inside the stone was never in view.
    assert.equal(handle.perception.believedAt(4, -2, 4) ?? null, null);
    assert.equal(installRouting(agent), handle, 'and routing is set up once');
    bot.emit('end');
    assert.equal(fairLegsOf(bot), null, 'the legs come off when the bot leaves');
});

test('under fair play with corridors off, the legs walk in stretches', () => {
    const { agent, bot } = setUpFair({ fair_play: 'strict', corridors: false });
    assert.ok(fairLegsOf(bot), 'the bot has legs');
    assert.equal(agent.routing.corridors, null);
    bot.emit('end');
});

test('under fair play whose rules leave route planning alone, travel is stock Mindcraft-CE\'s', () => {
    const { agent, bot } = setUpFair({ fair_play: 'custom', fair_play_custom: { route_planning: 'all' }, corridors: true });
    assert.equal(agent.routing, undefined);
    assert.equal(fairLegsOf(bot), null);
    bot.emit('end');
});

test('with corridors off, travel with fair play off is stock Mindcraft-CE\'s', () => {
    const { agent, bot } = setUp({ fair_play: 'off', corridors: false });
    assert.equal(installRouting(agent), null);
    assert.equal(fairLegsOf(bot), null);
});
