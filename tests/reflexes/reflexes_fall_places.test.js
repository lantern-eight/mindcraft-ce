// SPDX-License-Identifier: CC0-1.0
// Where the bot fell (src/agent/reflexes/fall_places.js): a body moved by hand, tick by tick, and the pathfinder's own route
// search for what an edge it fell off does to a walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { planRoute, walkerBot } from '../helpers/walker_bot.js';
import { attach } from '../helpers/attach.js';
import { tempDir } from '../helpers/temp_dir.js';
import { addPlaceCosts } from '../../src/agent/library/route_search.js';
import { createFallPlaces } from '../../src/agent/reflexes/fall_places.js';

/** A bot whose body is put where a test says. `down` lets it fall to a height, as fast as a body falls. */
function body() {
    const falls = createFallPlaces();
    const bot = { game: { gameMode: 'survival' }, entity: { position: new Vec3(0.5, 105, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, isInWater: false } };
    const to = (x, y, z, { onGround = true, isInWater = false, vy = 0 } = {}) => {
        Object.assign(bot.entity, { position: new Vec3(x, y, z), velocity: new Vec3(0, vy, 0), onGround, isInWater });
        falls.tick(bot);
    };
    const down = (toY, landing = {}) => {
        const { x, z } = bot.entity.position;
        for (let y = bot.entity.position.y, vy = -0.08; y + vy > toY; y += vy, vy = (vy - 0.08) * 0.98) to(x, y + vy, z, { onGround: false, vy });
        if (landing) to(x, toY, z, landing);
    };
    to(0.5, 105, 0.5);
    return { bot, falls, to, down, places: () => falls.zones.list().map(({ x, y, z }) => [x, y, z]) };
}

test('a fall is remembered by the edge it began at', () => {
    const { to, down, places } = body();
    to(0.9, 105, 0.5);
    to(1.35, 105, 0.5, { onGround: false });
    down(85);
    assert.deepEqual(places(), [[0.9, 105, 0.5]]);
});

test('a jump that fell short is remembered by where it set off', () => {
    const { to, down, places } = body();
    for (const [x, y, vy] of [[0.8, 105.42, 0.42], [1.1, 106, 0.2], [1.5, 106.25, 0]]) to(x, y, 0.5, { onGround: false, vy });
    down(85);
    assert.deepEqual(places(), [[0.5, 105, 0.5]]);
});

test('a death in the fall counts as the fall\'s end', () => {
    const { bot, falls, down, places } = body();
    down(86, null);
    falls.died(bot);
    assert.deepEqual(places(), [[0.5, 105, 0.5]]);
});

test('a short drop, a dive, a ladder and a teleport are no falls', () => {
    const { bot, falls, to, down, places } = body();
    down(100);
    to(0.5, 105, 0.5);
    down(85, { onGround: false, isInWater: true });
    to(0.5, 105, 0.5);
    for (let y = 105; y > 85; y -= 0.15) to(0.5, y, 0.5, { onGround: false, vy: -0.15 });
    to(0.5, 85, 0.5);
    to(0.5, 140, 0.5);
    to(0.5, 85, 0.5);
    bot.game.gameMode = 'creative';
    down(60);
    bot.game.gameMode = 'survival';
    falls.died(bot);
    assert.deepEqual(places(), []);
});

test('the places are kept for each world', () => {
    const dir = tempDir('falls-'), [here, nether] = ['here', 'nether'].map(name => path.join(dir, name, 'falls.json'));
    const { falls, to, down, places } = body();
    falls.open(here);
    to(0.5, 105, 0.5);
    down(85);
    assert.deepEqual(places(), [[0.5, 105, 0.5]]);
    falls.open(nether);
    assert.deepEqual(places(), []);
    const restarted = body();
    restarted.falls.open(here);
    assert.deepEqual(restarted.places(), [[0.5, 105, 0.5]]);
});

test('a walk goes round an edge the bot fell off, and along it when there is no other way', () => {
    const world = fixtureWorld({ min: [-16, -24, -24], max: [48, 8, 24] });
    world.fill('stone', [-16, 0, 0], [48, 0, 16]); // a plateau, a drop on its side at z 0
    const bot = walkerBot(world, { position: [0.5, 1, 0.5] });
    const { falls } = body();
    attach(bot, ctx => { addPlaceCosts(ctx, falls.zones); });
    const route = () => planRoute(bot, new pf.Movements(bot), new pf.goals.GoalBlock(30, 1, 0));
    const closest = cells => Math.min(...cells.map(cell => { const [x, , z] = cell.split(',').map(Number); return Math.hypot(x - 15, z); }));
    assert.ok(closest(route().cells) < 2, 'straight along the edge');
    falls.zones.note('fall', { x: 15.5, y: 1, z: 0.5 });
    const round = route();
    assert.equal(round.status, 'success');
    assert.ok(closest(round.cells) >= 3.5, `kept off the edge (came within ${closest(round.cells)})`);
    world.fill('air', [10, 0, 1], [20, 0, 16]); // nothing left but the rim
    assert.equal(route().status, 'success');
});
