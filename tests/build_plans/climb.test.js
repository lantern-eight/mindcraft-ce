// SPDX-License-Identifier: CC0-1.0
// What the bot climbed on and takes down after, and the look round before it says finished.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { climbedOn, noteStep, walkAsBuilder } from '../../src/agent/build_plans/climb.js';
import { lookOver } from '../../src/agent/build_plans/look_over.js';
import { shapeForTrip } from '../../src/agent/library/trip_way.js';

const cell = { x: 0, y: 66, z: 0 };

test('what the bot climbed on is known until it is gone, in the next call too', () => {
    const bot = {}, world = new Map(), key = ({ x, y, z }) => `${x},${y},${z}`;
    const plan = { seenAt: (_, spot) => (world.has(key(spot)) ? { name: world.get(key(spot)) } : null), isDone: (_, spot) => world.get(key(spot)) === spot.name };
    const put = (x, y, z, name) => { world.set(`${x},${y},${z}`, name); noteStep(bot, { position: new Vec3(x, y, z), name }); };
    const cells = [{ ...cell, name: 'oak_planks' }];
    const first = climbedOn(bot, cells, plan);
    put(2, 64, 0, 'dirt'); put(2, 65, 0, 'dirt'); put(0, 66, 0, 'oak_planks'); put(40, 64, 0, 'dirt');
    assert.deepEqual(first.left().map(key), ['2,65,0', '2,64,0'], 'the highest first; not the plan\'s own, nor one far off');
    first.stop();
    put(2, 66, 0, 'dirt'); // no longer building
    world.delete('2,64,0'); // out of sight, which doesn't say it is gone
    const next = climbedOn(bot, cells, plan);
    assert.deepEqual(next.left().map(key), ['2,65,0', '2,64,0']);
    world.set('2,65,0', 'grass_block'); // dirt grows grass
    assert.equal(next.left().length, 2);
    world.set('2,65,0', 'air'); world.set('2,64,0', 'air');
    assert.deepEqual(next.left(), []);
    next.stop();
});

test('before a plan is finished, what is only remembered is looked at again', async () => {
    const cells = Array.from({ length: 6 }, (_, x) => ({ x, y: 64, z: 0, name: 'oak_planks' })), seen = new Map(), looks = [];
    const bot = {
        output: 'as it was', interrupt_code: false, entity: { position: new Vec3(20, 64, 20), eyeHeight: 1.62 },
        // Whatever it looks toward is in view from then on, but for one block that something hides.
        lookAt: aim => { looks.push(aim); for (const each of cells) if (Math.abs(each.x + 0.5 - aim.x) < 2 && each.x !== 5) seen.set(each, 2000); return Promise.resolve(); },
        pathfinder: { goto: () => Promise.reject(new Error('no way')) }, modes: { isOn: () => false },
    };
    const seenAt = (_, each) => (seen.get(each) ? { name: 'air' } : { name: 'oak_planks', rememberedAt: each.x === 0 ? 1500 : 500 });
    const needsLook = each => (seenAt(bot, each).rememberedAt ?? Infinity) < 1000;
    await lookOver(bot, cells, needsLook);
    assert.ok(looks.length && looks.length <= 24, `${looks.length} looks`);
    assert.deepEqual(cells.filter(each => !seen.has(each)).map(({ x }) => x).filter(x => x > 0), [5], 'all but the hidden one');
    assert.equal(bot.output, 'as it was');
    looks.length = 0;
    await lookOver(bot, cells.slice(0, 1), needsLook);
    assert.equal(looks.length, 0, 'what was seen while it built needs no second look');
});

test('a step inside the building is one still, though nothing has to go from there for the plan', () => {
    const bot = {}, spot = { x: 0, y: 65, z: 0 };
    const climbed = climbedOn(bot, [{ ...cell, name: 'oak_planks' }, { ...spot, name: 'air', inside: true }], { seenAt: () => ({ name: 'cobblestone' }), isDone: () => true });
    noteStep(bot, { position: new Vec3(0, 65, 0), name: 'cobblestone' });
    assert.equal(climbed.left().length, 1);
    climbed.stop();
});

test('while it builds the bot climbs only on what it gets back, and digs through no window', () => {
    const bag = [{ type: 1 }], movements = () => ({ scafoldingBlocks: [1, 2], allow1by1towers: true });
    const bot = { pathfinder: { thinkTimeout: 30000 }, inventory: { items: () => bag }, registry: { items: { 1: { name: 'dirt' }, 2: { name: 'cobblestone' } }, blocksByName: { dirt: {}, cobblestone: { harvestTools: { 9: true } } } } };
    const shaped = () => { const moves = movements(); shapeForTrip(bot, moves); return moves.scafoldingBlocks; };
    const end = walkAsBuilder(bot, ({ name }) => (name === 'glass' ? 100 : 0), where => (where === 'the spot' ? 100 : 0)), now = { ...movements(), exclusionAreasBreak: [] };
    shapeForTrip(bot, now);
    const price = name => now.exclusionAreasBreak.reduce((sum, ask) => sum + ask({ name }), 0);
    assert.ok(price('glass') >= 100 && price('dirt') === 0, 'a window is not dug through');
    assert.deepEqual(shaped(), [1], 'no pickaxe: cobblestone would be lost');
    assert.equal(bot.pathfinder.thinkTimeout, 6000);
    bag.push({ type: 9 });
    assert.deepEqual(shaped(), [1, 2]);
    const put = where => now.exclusionAreasPlace.reduce((sum, ask) => sum + ask(where), 0);
    assert.ok(put('the spot') >= 100 && put('beside it') === 0, 'nor does it put a step where one may not go');
    end();
    assert.equal(put('the spot'), 0);
    assert.equal(price('glass'), 0, 'once it is done, walks are as they were');
    bag.pop();
    assert.deepEqual(shaped(), [1, 2]);
    assert.equal(bot.pathfinder.thinkTimeout, 30000);
});

test('a step with something on every side of it is left where it is, without a walk', async () => {
    const spot = { x: 0, y: 64, z: 0 }, bot = { interrupt_code: false, entity: { position: new Vec3(0.5, 64, 3.5) }, pathfinder: {}, lookAt: () => assert.fail('it looks for no side') };
    const isShut = ({ x, y, z }) => Math.abs(x) + Math.abs(y - 64) + Math.abs(z) <= 1;
    const climbed = climbedOn(bot, [cell], { seenAt: (_, each) => ({ name: isShut(each) ? 'dirt' : 'air' }), isDone: () => false, isBody: ({ name }) => name !== 'air' });
    noteStep(bot, { position: new Vec3(0, 64, 0), name: 'dirt' });
    assert.equal(await climbed.takeDown(spot), false);
    assert.equal(climbed.left().length, 1);
    climbed.stop();
});
