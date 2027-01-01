// SPDX-License-Identifier: CC0-1.0
// !breakBlockAt under the good-neighbor rules: it takes down a block the bot built on its own idea, the one it was told to
// break and no other, and no route is planned through it.
import test from 'node:test';
import assert from 'node:assert/strict';
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { loadGameData } from '../helpers/game_data.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { withAction } from '../../src/agent/action_context.js';

await loadGameData();
const { getCommand } = await import('../../src/agent/commands/index.js');
const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');

async function botWithItsBuild() {
    const world = fixtureWorld();
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    for (const x of [2, 3]) world.set('oak_planks', x, 1, 0);
    world.set('white_bed', 2, 1, 2, { facing: 'east', part: 'foot' });
    world.set('white_bed', 3, 1, 2, { facing: 'east', part: 'head' });
    const bot = walkerBot(world, { position: [0.5, 1, 0.5] });
    const dug = [], routesMay = [];
    Object.assign(bot, { output: '', digTime: () => 50, interrupt_code: false, game: { ...bot.game, gameMode: 'creative', dimension: 'overworld' } });
    const agent = {
        bot, name: 'Bot', shut_up: true, blocked_actions: [], isIdle: () => true,
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt() { bot.interrupt_code = true; },
    };
    agent.actions = new ActionManager(agent);
    bot.dig = block => {
        dug.push(block.position.x);
        routesMay.push(new pf.Movements(bot).safeToBreak(block));
        bot.emit('diggingCompleted', block);
        return Promise.resolve();
    };
    const rules = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: true } } });
    await withAction({ id: 'build', bot, signal: new AbortController().signal, cleanups: new Set() }, () => {
        for (const [x, z] of [[2, 0], [3, 0], [2, 2]]) bot.emit('blockPlaced', null, bot.blockAt(new Vec3(x, 1, z)));
    });
    return { agent, bot, dug, routesMay, rules };
}

test('the block it was told to break comes down, and once the order is over none does', async () => {
    const { agent, bot, dug, routesMay, rules } = await botWithItsBuild();
    try {
        const result = await getCommand('!breakBlockAt', agent).perform.structured(agent, 2, 1, 0);
        assert.equal(result.success, true, result.message);
        assert.deepEqual(dug, [2]);
        assert.deepEqual(routesMay, [false], 'no walk goes through it, not even then');
        await assert.rejects(bot.dig(bot.blockAt(new Vec3(3, 1, 0))), /refused: I built it to keep/);
    } finally { rules.stop(); }
    assert.equal(getCommand('!breakBlockAt', agent), getCommand('!breakBlockAt'), 'Mindcraft\'s own again with the rules off');
});

test('a bed is its own by either half, though it put it down by one', async () => {
    const { agent, bot, dug, rules } = await botWithItsBuild();
    try {
        for (const x of [2, 3]) assert.equal(rules.protector.refusal(bot.blockAt(new Vec3(x, 1, 2)))?.why, 'kept');
        const result = await getCommand('!breakBlockAt', agent).perform.structured(agent, 3, 1, 2);
        assert.equal(result.success, true, result.message);
        assert.deepEqual(dug, [3]);
    } finally { rules.stop(); }
});
