// SPDX-License-Identifier: CC0-1.0
// How a shelter reads the cells round the bot, on real blocks: what each is, whether it may be dug, and what a room is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { walkerBot } from '../helpers/walker_bot.js';
import { answer } from '../helpers/slots.js';
import { loadGameData } from '../helpers/game_data.js';
import { PROTECTOR } from '../../src/agent/neighbor/points.js';
import { cellReader, closedRoom, closerCount, closers, inTheOpen, kindOf, underOpenSky } from '../../src/agent/nights/cells.js';
import { bedSpot } from '../../src/agent/nights/bed.js';
import { kindAt } from '../../src/agent/nights/hands.js';

await loadGameData();

function botIn(build) {
    const world = fixtureWorld();
    world.fill('grass_block', [-8, -1, -8], [8, -1, 8]);
    build?.(world);
    const bot = walkerBot(world, { position: [0.5, 0, 0.5] });
    return { world, bot };
}

test('a cell is open, solid, falling, fluid or something else', () => {
    const { bot } = botIn(world => {
        ['stone', 'gravel', 'water', 'oak_slab', 'short_grass', 'oak_fence', 'glass', 'magma_block', 'oak_leaves'].forEach((name, i) => world.set(name, i - 4, 0, 5));
    });
    const kinds = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map(x => kindAt(bot, { x, y: 0, z: 5 }));
    assert.deepEqual(kinds, ['solid', 'falling', 'fluid', 'other', 'open', 'other', 'solid', 'other', 'solid']);
    assert.equal(kindOf(null), 'unknown');
    assert.equal(kindAt(bot, { x: 0, y: 3, z: 0 }), 'open');
});

test('for a block to dig: how long by hand, whether it gives a block, and whether it is someone\'s', () => {
    const { bot } = botIn(world => { world.set('stone', 2, 0, 0); });
    const at = cellReader(bot);
    const grass = at({ x: 1, y: -1, z: 0 });
    assert.deepEqual([grass.kind, grass.free, grass.gives], ['solid', true, true]);
    assert.ok(grass.ms < 1200, `${grass.ms} ms`);
    const stone = at({ x: 2, y: 0, z: 0 });
    assert.deepEqual([stone.free, stone.gives], [true, false], 'stone by hand gives nothing');
    answer(bot, PROTECTOR, { refusal: block => (block.position.x === 1 ? { why: 'area', text: '' } : null) });
    assert.equal(at({ x: 1, y: -1, z: 0 }).free, false);
    assert.equal(at({ x: 2, y: 0, z: 0 }).free, true);
});

test('dirt goes before planks, and sand closes nothing', () => {
    const items = [{ name: 'oak_planks', count: 5 }, { name: 'sand', count: 9 }, { name: 'dirt', count: 2 }, { name: 'bread', count: 1 }, { name: 'cobblestone', count: 3 }];
    const bot = { inventory: { items: () => items } };
    assert.deepEqual(closers(bot).map(item => item.name), ['dirt', 'cobblestone', 'oak_planks']);
    assert.equal(closerCount(bot), 10);
});

test('a tree is no roof, and a ledge is', () => {
    assert.equal(underOpenSky(botIn().bot), true);
    assert.equal(underOpenSky(botIn(world => world.set('oak_leaves', 0, 5, 0)).bot), true);
    assert.equal(underOpenSky(botIn(world => world.set('stone', 0, 5, 0)).bot), false);
});

test('a room with its door shut and a lamp in it is as good as a shelter', () => {
    const house = ({ lamp = true, open = 'false' } = {}) => world => {
        world.fill('oak_planks', [-3, 0, -3], [3, 3, 3]);
        world.fill('air', [-2, 0, -2], [2, 2, 2]);
        world.set('oak_door', 3, 0, 0, { half: 'lower', open });
        world.set('oak_door', 3, 1, 0, { half: 'upper', open });
        if (lamp) world.set('torch', -2, 0, -2);
    };
    assert.equal(closedRoom(botIn(house()).bot), true);
    assert.equal(closedRoom(botIn(house({ open: 'true' })).bot), false, 'the door stands open');
    assert.equal(closedRoom(botIn(house({ lamp: false })).bot), false, 'a dark room makes mobs of its own');
    assert.equal(closedRoom(botIn().bot), false, 'a field');
});

test('a bed goes where two free cells lie in a row on whole ground', () => {
    const { bot } = botIn(world => { world.set('stone', 2, 0, 0); world.set('air', -1, -1, 0); });
    const spot = bedSpot(cell => kindAt(bot, cell), { x: 0, y: 0, z: 0 });
    assert.deepEqual([spot.foot, spot.head], [{ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 2 }]);
});

test('asleep in the open it is in no closed room, on Bedrock Edition too, where it reads as under its bed', () => {
    const { bot } = botIn(world => { world.fill('stone', [-8, -4, -8], [8, -2, 8]); world.set('red_bed', 0, 0, 0); });
    bot.entity.position.y = -1;
    assert.equal(closedRoom(bot), true, 'in the ground there, awake, it would be');
    bot.isSleeping = true;
    assert.equal(closedRoom(bot), false);
    assert.equal(inTheOpen(bot), true);
});
