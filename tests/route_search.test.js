// SPDX-License-Identifier: CC0-1.0
// What the pathfinder asks as it plans a route (src/agent/library/route_search.js), with the library's own Movements:
// each question is asked at a point of the bot the search is for, and with nobody there the library answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import { fixtureWorld } from './helpers/fixture_world.js';
import { walkerBot } from './helpers/walker_bot.js';
import { attach } from './helpers/attach.js';
import { answer } from './helpers/slots.js';
import { PLACE_PRICE, ROUTE_CELLS, ROUTE_DIG, ROUTE_MOBS, ROUTE_STEPS, addPlaceCosts, librarySteps, placeCostAt } from '../src/agent/library/route_search.js';

function setUp() {
    const world = fixtureWorld({ min: [-8, -4, -8], max: [8, 8, 8] });
    world.fill('stone', [-8, 0, -8], [8, 0, 8]);
    world.fill('dirt', [3, 1, 0], [3, 1, 0]);
    const bot = walkerBot(world, { position: [0.5, 1, 0.5] });
    return { bot, movements: new pf.Movements(bot), dirt: bot.blockAt(new Vec3(3, 1, 0)) };
}
const at = (x, y, z) => ({ x, y, z, remainingBlocks: 0 });
const told = moves => moves.map(move => [move.hash, move.cost]);

test('with nobody at the points, every question gets the library\'s own answer, with a kernel or without', () => {
    const { bot, movements, dirt } = setUp();
    const own = told(librarySteps(movements, at(0, 1, 0)));
    assert.ok(own.length > 0);
    for (const kernel of [false, true]) {
        if (kernel) attach(bot, () => {});
        assert.deepEqual(told(movements.getNeighbors(at(0, 1, 0))), own);
        assert.equal(movements.getBlock(at(3, 1, 0), 0, 0, 0).name, 'dirt');
        assert.equal(movements.safeToBreak(dirt), true);
        assert.equal(placeCostAt(bot, 0, 1, 0), 0);
    }
});

test('a cell is what the answer to ROUTE_CELLS says, while steps are listed and apart from it, for that bot alone', () => {
    const { bot, movements } = setUp(), other = setUp();
    let asked = 0;
    // Everything beside the bot is taken for the stone under it.
    answer(bot, ROUTE_CELLS, (read, m, pos, dx, dy, dz) => { asked++; return read(m, pos, dx, dx || dz ? -1 : dy, dz); });
    assert.equal(movements.getBlock(at(0, 1, 0), 1, 0, 0).name, 'stone');
    assert.equal(asked, 1);
    const flat = hash => hash.split(',')[1] === '1' && hash !== '0,1,0';
    assert.ok(!movements.getNeighbors(at(0, 1, 0)).some(move => flat(move.hash) && !move.toBreak.length), 'no level step is open');
    assert.ok(asked > 20);
    assert.ok(other.movements.getNeighbors(at(0, 1, 0)).some(move => flat(move.hash)), 'another bot walks on as before');
    answer(bot, ROUTE_CELLS, null);
    assert.ok(movements.getNeighbors(at(0, 1, 0)).some(move => flat(move.hash)), 'the answer taken back, the loaded blocks again');
});

test('a block is dug when the library, whoever protects it and the legs all let it be', () => {
    const { bot, movements, dirt } = setUp();
    const order = [];
    let protect = true, legs = true;
    // Attached the other way round from how they stand.
    attach(bot, ctx => ctx.intercept(ROUTE_DIG, 'protect', (next, m, block) => { order.push('protect'); return next(m, block) && protect; }));
    attach(bot, ctx => ctx.intercept(ROUTE_DIG, 'legs', (next, m, block) => { order.push('legs'); return next(m, block) && legs; }));
    assert.equal(movements.safeToBreak(dirt), true);
    assert.deepEqual(order, ['legs', 'protect']);
    protect = false;
    assert.equal(movements.safeToBreak(dirt), false);
    [protect, legs] = [true, false];
    assert.equal(movements.safeToBreak(dirt), false);
    legs = true;
    movements.canDig = false;
    assert.equal(movements.safeToBreak(dirt), false, 'and nobody lets it dig what the library would not');
});

test('a step pays the rise in the sum of all prices, not each source\'s own rise', () => {
    const { bot, movements } = setUp();
    const costs = () => new Map(told(movements.getNeighbors(at(0, 1, 0))));
    const plain = costs();
    const east = { priceAt: x => 10 * x }, west = { priceAt: x => -4 * x };
    const piece = attach(bot, ctx => { addPlaceCosts(ctx, east); addPlaceCosts(ctx, west); return { stop: ctx.stop }; });
    assert.equal(placeCostAt(bot, 1.7, 1, 0), 6);
    assert.equal(costs().get('1,1,0'), plain.get('1,1,0') + 6);
    assert.equal(costs().get('-1,1,0'), plain.get('-1,1,0'), 'down the slope is free');
    piece.stop();
    assert.deepEqual([...costs()], [...plain]);
    assert.throws(() => attach(bot, ctx => addPlaceCosts(ctx, {})), /priceAt/);
});

test('steps and mobs can be answered by a module, and priced steps are the ones it lists', () => {
    const { bot, movements } = setUp();
    let mobs = 0;
    attach(bot, ctx => {
        ctx.intercept(ROUTE_STEPS, 'legs', (next, m, node) => next(m, node).filter(move => move.x > 0));
        ctx.intercept(ROUTE_MOBS, 'legs', (next, m) => { mobs++; return next(m); });
        ctx.intercept(PLACE_PRICE, 'sum', (rest, x, y, z) => rest(x, y, z) + x);
    });
    const own = new Map(told(librarySteps(movements, at(0, 1, 0))));
    const listed = movements.getNeighbors(at(0, 1, 0));
    assert.ok(listed.length && listed.every(move => move.x > 0 && move.cost === own.get(move.hash) + move.x));
    movements.updateCollisionIndex();
    assert.equal(mobs, 1);
});

test('nothing but route_search.js puts anything on the pathfinder\'s Movements class', () => {
    const patchers = readdirSync('src', { recursive: true }).filter(file => file.endsWith('.js')).map(file => path.posix.join('src', file.split(path.sep).join('/')))
        .filter(file => /Movements\.prototype/.test(readFileSync(file, 'utf8')));
    assert.deepEqual(patchers, ['src/agent/library/route_search.js'], 'stand at one of its points instead');
});
