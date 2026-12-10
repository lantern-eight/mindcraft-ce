// SPDX-License-Identifier: CC0-1.0
// This fork's routing with fair play off: fair legs over every block the server sent, and corridors on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { fairLegsOf } from '../../src/agent/legs/fair_legs.js';
import { installRouting } from '../../src/agent/corridor/install.js';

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

test('with fair play on, fair play installs the routing itself', () => {
    const { agent, bot } = setUp({ fair_play: 'strict', corridors: true });
    assert.equal(installRouting(agent), null);
    assert.equal(agent.routing, undefined);
    assert.equal(fairLegsOf(bot), null);
});

test('with corridors off, travel with fair play off is stock Mindcraft-CE\'s', () => {
    const { agent, bot } = setUp({ fair_play: 'off', corridors: false });
    assert.equal(installRouting(agent), null);
    assert.equal(fairLegsOf(bot), null);
});
