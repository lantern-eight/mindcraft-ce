// SPDX-License-Identifier: CC0-1.0
// Trips that say how the bot may get there: the way every walk of the trip plans by, a goal by x and z alone,
// and the two commands as the model calls them, on pretend walks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { WAYS, setTripWay, tripWayOf, mayDig, mayBuild, shapeForTrip } from '../../src/agent/library/trip_way.js';
import { parseWay, tripBy, goToColumn, tripCommands, XZ_WITHIN } from '../../src/agent/trips/commands.js';
import { installTrips } from '../../src/agent/trips/install.js';
import { getCommand } from '../../src/agent/commands/index.js';

/** Movements as the pathfinder makes them, with only what a trip's way changes. */
const freshMovements = () => ({ canDig: true, scafoldingBlocks: [1, 2], allow1by1towers: true, digCost: 10 });

test('each way lets a trip dig, build, both, or neither, and shapes the movements to match', () => {
    const bot = {};
    for (const [way, can] of Object.entries(WAYS)) {
        setTripWay(bot, way);
        assert.equal(tripWayOf(bot), way);
        assert.equal(mayDig(bot), can.dig, way);
        assert.equal(mayBuild(bot), can.build, way);
        const a = freshMovements(), b = freshMovements();
        shapeForTrip(bot, a, b);
        for (const moves of [a, b]) {
            assert.equal(moves.canDig, can.dig, `${way} digs`);
            assert.equal(moves.allow1by1towers, can.build, `${way} towers`);
            assert.equal(moves.scafoldingBlocks.length > 0, can.build, `${way} bridges`);
            assert.equal(moves.digCost, 10, 'the price of a dig is left as it is');
        }
    }
    setTripWay(bot, null);
    assert.equal(tripWayOf(bot), 'any', 'a bot told nothing may do anything');
    setTripWay(bot, 'fly');
    assert.equal(tripWayOf(bot), 'any', 'nor does a way that is not one change that');
});

test('a way is read from what the model wrote, and nothing else is one', () => {
    assert.equal(parseWay('walk'), 'walk');
    assert.equal(parseWay(' Dig '), 'dig');
    assert.equal(parseWay('BUILD'), 'build');
    assert.equal(parseWay('any'), 'any');
    for (const word of ['', 'swim', 'toString', '__proto__', null, undefined]) assert.equal(parseWay(word), null, String(word));
});

test('a trip holds its way for every walk in it, and lets go of it however it ends', async () => {
    const bot = {};
    let during = null;
    assert.equal(await tripBy(bot, 'walk', async () => { during = tripWayOf(bot); return true; }), true);
    assert.equal(during, 'walk');
    assert.equal(tripWayOf(bot), 'any');
    await assert.rejects(tripBy(bot, 'dig', async () => { during = tripWayOf(bot); throw new Error('interrupted'); }), /interrupted/);
    assert.equal(during, 'dig');
    assert.equal(tripWayOf(bot), 'any');
});

/** A bot at the origin whose walks are pretend: each goes where `to` says and returns what `walked` says. */
function standIn() {
    return { entity: { position: new Vec3(0.5, 64, 0.5) }, output: '' };
}

test('a trip to a column ends on the ground there, whatever its height, and asks for no height', async () => {
    const bot = standIn();
    let asked = null;
    const goToGoal = async (b, goal) => { asked = goal; b.entity.position = new Vec3(300.5, 91, -120.5); return true; };
    assert.equal(await goToColumn(bot, 300, -121, { goToGoal }), true);
    assert.equal(asked.constructor.name, 'GoalNearXZ');
    assert.equal(asked.x, 300);
    assert.equal(asked.z, -121);
    assert.equal(asked.rangeSq, XZ_WITHIN * XZ_WITHIN);
    assert.equal(asked.y, undefined);
    assert.match(bot.output, /reached 300, -121, on the ground at height 91/);
});

test('a trip to a column that falls short says how far, and what its way held it from', async () => {
    const bot = standIn();
    const goToGoal = async b => { b.entity.position = new Vec3(40.5, 70, 0.5); return true; };
    assert.equal(await goToColumn(bot, 100, 0, { way: 'walk', goToGoal }), false);
    assert.match(bot.output, /Unable to reach 100, 0: you are 60 blocks away/);
    assert.match(bot.output, /on foot only; a trip that may dig or build/);

    const any = standIn();
    assert.equal(await goToColumn(any, 100, 0, { goToGoal }), false);
    assert.doesNotMatch(any.output, /on foot only|placed no blocks|dug nothing/, 'a trip that may do anything was held from nothing');

    const thrown = standIn();
    assert.equal(await goToColumn(thrown, 100, 0, { way: 'build', goToGoal: async () => { throw new Error('No path to the goal!'); } }), false);
    assert.match(thrown.output, /Pathfinding stopped: No path to the goal!\.\nUnable to reach .* dug nothing/);
});

test('a trip to a column that stopped by itself adds nothing to what it said', async () => {
    const bot = standIn();
    bot.output = 'Stopped the walk with 300 blocks to go: night has fallen.\n';
    const goToGoal = async () => false;
    assert.equal(await goToColumn(bot, 400, 0, { way: 'walk', goToGoal }), false);
    assert.equal(bot.output, 'Stopped the walk with 300 blocks to go: night has fallen.\n');
});

/** An agent whose actions run at once, and the two commands on pretend walks that note the way they walked by. */
function setup() {
    const bot = standIn();
    const ways = [];
    const goToGoal = async (b, goal) => { ways.push(tripWayOf(b)); b.entity.position = new Vec3(goal.x + 0.5, 70, goal.z + 0.5); return true; };
    const goToPosition = async (b, x, y, z, within) => { ways.push(tripWayOf(b)); b.entity.position = new Vec3(x, y, z); b.output += `reached within ${within}\n`; return true; };
    const agent = {
        bot,
        actions: { async runAction(label, fn) { bot.output = ''; const success = await fn(); return { success, message: bot.output, interrupted: false, label }; } },
    };
    const [toXZ, toXYZ] = tripCommands({ goToGoal, goToPosition });
    return { agent, bot, ways, toXZ, toXYZ };
}

test('the two commands are actions with a place and a way, walking by the way they were given', async () => {
    const { agent, bot, ways, toXZ, toXYZ } = setup();
    assert.deepEqual(Object.keys(toXZ.params), ['x', 'z', 'way']);
    assert.deepEqual(Object.keys(toXYZ.params), ['x', 'y', 'z', 'way']);
    assert.match(await toXZ.perform(agent, 50, -20, 'walk'), /reached 50, -20, on the ground at height 70/);
    assert.match(await toXYZ.perform(agent, 10, 64, 10, 'build'), /reached within 1/);
    assert.deepEqual(ways, ['walk', 'build']);
    assert.equal(tripWayOf(bot), 'any', 'the way ends with the trip');
});

test('a way that is not one is refused before the bot moves', async () => {
    const { agent, ways, toXZ, toXYZ } = setup();
    assert.match(await toXZ.perform(agent, 50, -20, 'swim'), /"swim" is not a way to go/);
    assert.match(await toXYZ.perform(agent, 1, 2, 3, ''), /is not a way to go/);
    for (const perform of [toXZ.perform, toXYZ.perform]) assert.equal((await perform.structured(agent, 1, 2, 'swim', 'swim')).success, false, 'and has failed');
    assert.deepEqual(ways, []);
});

test('the setting adds the commands, and leaves them out unless it is an outright true', () => {
    assert.equal(installTrips({}, { config: {} }), null);
    assert.equal(installTrips({}, { config: { trips: 'yes' } }), null);
    const agent = {};
    const installed = installTrips(agent, { config: { trips: true } });
    assert.deepEqual(installed.commands, ['!goToXZ', '!goToXYZ']);
    assert.ok(getCommand('!goToXZ', agent));
    assert.ok(getCommand('!goToXYZ', agent));
});
