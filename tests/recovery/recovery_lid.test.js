// SPDX-License-Identifier: CC0-1.0
// The lid over a bot that is shut in: opened when that lets it out, and left when it holds something back or the bot is
// not held in by it.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { loadGameData } from '../helpers/game_data.js';
import { ask, defineModule, kernelOf, runAlone } from '../../src/agent/framework/index.js';
import { LAST_RESORTS } from '../../src/agent/library/points.js';
import { PROTECTOR } from '../../src/agent/neighbor/points.js';

await loadGameData();
const { installStuckRecovery } = await import('../../src/agent/recovery/install.js');
for (const method of ['log', 'warn']) console[method] = () => {};

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) kernelOf(agent)?.dispose(); });

/** What a walk that found no way digs over the head of a bot in a hole two deep, every block of which it placed itself. */
async function opened(build = () => {}) {
    const world = fixtureWorld();
    world.fill('dirt', [-8, -3, -8], [8, 0, 8]);
    world.fill('air', [0, -2, 0], [0, -1, 0]);
    build(world);
    const bot = walkerBot(world, { position: [0.5, -2, 0.5] });
    const dug = [];
    Object.assign(bot, { output: '', digTime: () => 1, dig: async block => { dug.push(`${block.position.x},${block.position.y},${block.position.z}`); } });
    const agent = { name: 'Bob', bot };
    agents.push(agent);
    runAlone(defineModule({ name: 'owner_of_all', setup: ctx => ctx.provide(PROTECTOR, { whose: () => ({ own: 'kept', owner: null }), permit: () => () => {} }) }), agent, { config: {} });
    installStuckRecovery(agent, { config: { stuck_recovery: true } });
    let walks = 0;
    const go = async () => { if (!walks++) throw Object.assign(new Error('No path to the goal!'), { name: 'NoPath' }); };
    await ask(bot, LAST_RESORTS).walk(bot, { x: 30, y: 1, z: 0 }, () => {}, go);
    assert.equal(walks, 2);
    return dug;
}

test('the lid of a hole the bot is shut in is opened', async () => {
    assert.deepEqual(await opened(), ['0,0,0']);
});

test('the lid of a hole dug down by steps is opened', async () => {
    assert.deepEqual(await opened(world => world.set('air', 1, -1, 0)), ['0,0,0']);
});

test('a lid that keeps water, lava or sand out stays', async () => {
    assert.deepEqual(await opened(world => world.set('water', 0, 1, 0)), []);
    assert.deepEqual(await opened(world => world.set('lava', 1, 0, 0)), []);
    assert.deepEqual(await opened(world => world.set('gravel', 0, 1, 0)), []);
    assert.deepEqual(await opened(world => world.set('gravel', 1, 0, 0)), ['0,0,0'], 'what lies beside it does not fall in');
});

test('a bot with room about it, or a way out beside it, keeps its roof', async () => {
    assert.deepEqual(await opened(world => world.fill('air', [1, -1, 0], [1, 3, 0])), []);
    assert.deepEqual(await opened(world => world.fill('air', [0, -2, 0], [2, -1, 2])), []);
});
