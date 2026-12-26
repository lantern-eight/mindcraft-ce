// SPDX-License-Identifier: CC0-1.0
// A shelter the bot has shut itself in: what gets in is fought behind closed walls, what has to be opened is not a night
// got through, and one it has left is not one it is in.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { withModes } from '../helpers/modes.js';
import { loadGameData } from '../helpers/game_data.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { ask, defineModule, kernelOf, runAlone } from '../../src/agent/framework/index.js';
import { SHUT_IN } from '../../src/agent/nights/points.js';
import { RESPAWN_BED } from '../../src/agent/death_recovery/points.js';

await loadGameData();
const { installNights } = await import('../../src/agent/nights/install.js');

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) kernelOf(agent)?.remove('nights'); });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const NIGHT = 18000, MORNING = 500;

/** A bot at night in a hole two deep, with dirt to close it over its head. It digs and sets blocks at once. */
function inAHole({ build = () => {} } = {}) {
    const world = fixtureWorld();
    world.fill('dirt', [-8, -3, -8], [8, -1, 8]);
    world.fill('air', [0, -2, 0], [0, -1, 0]);
    world.fill('dirt', [1, 0, 0], [1, 0, 0]);
    build(world);
    const bot = walkerBot(world, { position: [0.5, -2, 0.5] });
    const dug = [];
    Object.assign(bot, {
        health: 20, food: 20, username: 'Bob', time: { timeOfDay: NIGHT }, output: '', entities: {},
        game: { ...bot.game, gameMode: 'survival', difficulty: 'normal', dimension: 'overworld', minY: -64 },
        nearestEntity: (match = () => true) => Object.values(bot.entities).find(match) ?? null,
        look: async () => {}, lookAt: async () => {}, equip: async () => {}, setControlState() {}, digTime: () => 1,
        placeBlock: async (block, side) => { const at = block.position.plus(side); world.set('dirt', at.x, at.y, at.z); },
        dig: async block => { dug.push(`${block.position.x},${block.position.y},${block.position.z}`); world.set('air', block.position.x, block.position.y, block.position.z); },
    });
    bot.inventory = { items: () => [{ name: 'dirt', count: 64 }], slots: [] };
    bot.pathfinder.goto = async () => {};
    const agent = {
        name: 'Bob', bot, blocked_actions: [], shut_up: true, prompter: { profile: {} },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; }, requestInterrupt() { bot.interrupt_code = true; }, handleMessage: async () => {},
    };
    agent.actions = new ActionManager(agent);
    agent.isIdle = () => !agent.actions.executing;
    withModes(agent);
    agents.push(agent);
    return { agent, bot, world, dug, nights: installNights(agent, { config: { nights: true } }) };
}

const zombieBeside = bot => {
    const mob = { id: 7, type: 'hostile', name: 'zombie', isValid: true, height: 1.95, width: 0.6, position: new Vec3(0.6, -2, 0.6), metadata: [] };
    bot.entities[7] = mob;
    return mob;
};

test('a mob that got in is fought with the shelter left standing, though the fight walks after it', async () => {
    const { bot, dug, nights } = inAHole();
    assert.equal(await nights.shelter.make(), true);
    assert.equal(nights.shelter.holds, true);
    zombieBeside(bot);
    let fights = 0;
    bot.pvp = { attack() { fights++; bot.emit('goal_updated', {}, true); }, stop: async () => {} };
    setTimeout(() => { delete bot.entities[7]; }, 1200);
    setTimeout(() => { bot.time.timeOfDay = MORNING; }, 2400);
    const night = nights.shelter.stay();
    await wait(1000);
    assert.ok(fights > 0);
    assert.deepEqual(dug, []);
    assert.equal(nights.shelter.now?.closed, true);
    assert.equal(await night, true);
});

test('a shelter opened before morning is no night got through', async () => {
    const { bot, dug, nights } = inAHole();
    setTimeout(() => { bot.health = 12; }, 800);
    assert.equal(await nights.getThrough(), false);
    assert.equal(dug.length, 1, 'it opened it');
    assert.match(bot.output, /something hurt you in there/);
});

test('one it found closed and has left is not one it is shut in', async () => {
    const { agent, bot, nights } = inAHole({ build: world => world.set('dirt', 0, 0, 0) });
    await nights.shelter.make();
    assert.equal(ask(agent, SHUT_IN)(), true);
    bot.entity.position = new Vec3(5.5, 0, 5.5);
    assert.equal(ask(agent, SHUT_IN)(), false);
    assert.equal(nights.shelter.now.closed, false);
});

test('of walls, one whole side is taken down to get out by', async () => {
    // Three sides stand already, one of them only at the feet: the last block set down closes that one.
    const { bot, world, dug, nights } = inAHole({ build: world => {
        world.fill('dirt', [-8, -3, -8], [8, -1, 8]);
        world.fill('bedrock', [-8, -1, -8], [8, -1, 8]); // no digging in
        world.set('air', 1, 0, 0);
        world.fill('bedrock', [0, 0, 1], [0, 1, 1]);
        world.set('bedrock', 0, 0, -1);
    } });
    bot.entity.position = new Vec3(0.5, 0, 0.5);
    assert.equal(await nights.shelter.make(), true);
    assert.equal(nights.shelter.now.kind, 'walls');
    await nights.shelter.open();
    assert.equal(dug.length, 2);
    const [head, feet] = dug.map(cell => cell.split(',').map(Number));
    assert.deepEqual([head[0], head[2]], [feet[0], feet[2]], 'both of one side');
    assert.deepEqual([head[1], feet[1]], [1, 0]);
    assert.equal(world.getStateId(...head), 0);
});

test('with a bed in its bag it does not walk to where that bed stood', async () => {
    const { agent, bot, nights } = inAHole();
    runAlone(defineModule({ name: 'a_bed_far_off', setup: ctx => ctx.provide(RESPAWN_BED, () => ({ x: 30, y: 0, z: 0 })) }), agent, { config: {} });
    const walks = [];
    bot.pathfinder.goto = async goal => { walks.push(goal.x); };
    bot.inventory = { items: () => [{ name: 'red_bed', count: 1 }, { name: 'dirt', count: 64 }], slots: [] };
    setTimeout(() => { bot.time.timeOfDay = MORNING; }, 1500);
    await nights.getThrough();
    assert.equal(walks.includes(30), false);
});
