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
import { bedSpots } from '../../src/agent/nights/bed.js';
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

const spotsFor = bot => [...bedSpots(bot, { x: 0, y: 0, z: 0 })];
const at = ({ x, y, z }) => [x, y, z];

test('a bed goes where two free cells lie in a row on whole ground, the nearest first', () => {
    const { bot } = botIn(world => { world.set('stone', 2, 0, 0); world.set('air', -1, -1, 0); });
    const spots = spotsFor(bot), [first] = spots;
    assert.equal(first.foot.distanceTo({ x: 0, y: 0, z: 0 }), 1);
    assert.equal(spots.some(({ foot }) => foot.x === -1 && foot.z === 0), false, 'nothing under it there');
    const east = spots.find(({ foot }) => foot.x === 1 && foot.y === 0 && foot.z === 0);
    assert.notEqual(east.facing, 'east', 'a stone lies in the way of its head');
});

test('a place with room at the foot\'s end to put the bed down from comes before one that is nearer', () => {
    // Stones on every other cell round the bot: the first two free cells in a row have a stone behind them.
    const { bot } = botIn(world => { for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) if ((x + z) % 2) world.set('stone', x, 0, z); });
    const [first] = spotsFor(bot), behind = first.foot.minus(first.head).plus(first.foot);
    assert.equal(bot.blockAt(behind).name, 'air', `its foot at ${first.foot}, its head at ${first.head}`);
});

test('a bed goes a few steps off from one that stands there, and beside it only where there is no other room', () => {
    const beside = world => { world.set('red_bed', 2, 0, 0); world.set('red_bed', 2, 0, 1); };
    const { bot } = botIn(beside);
    const gap = ({ foot, head }) => Math.min(...[foot, head].flatMap(cell => [0, 1].map(z => Math.hypot(cell.x - 2, cell.z - z))));
    const spots = spotsFor(bot), last = spots.findLastIndex(spot => gap(spot) >= 4);
    assert.ok(last > 0);
    assert.ok(spots.slice(0, last + 1).every(spot => gap(spot) >= 4), 'every place away from it comes first');
    const { bot: shutIn } = botIn(world => {
        world.fill('stone', [-8, 0, -8], [8, 3, 8]);
        world.fill('air', [0, 0, 0], [3, 2, 1]);
        beside(world);
    });
    assert.ok(spotsFor(shutIn).length > 0);
});

test('a bed in the bag goes on dry ground: among ferns, and not in water', () => {
    const isWet = (bot, { foot, head }) => [foot, head].some(cell => bot.blockAt(cell).name === 'water');
    const pond = world => world.fill('water', [-8, 0, -8], [8, 0, 8]);
    const { bot } = botIn(world => { pond(world); world.fill('fern', [5, 0, 5], [6, 0, 6]); });
    assert.ok(spotsFor(bot).length > 0);
    assert.ok(spotsFor(bot).every(spot => !isWet(bot, spot)));
    assert.deepEqual(spotsFor(botIn(pond).bot), []);
});

test('on a slope the place for a bed is a few steps off, and not under something', () => {
    // Steps up to the east, each a block deep, and down to the west, with one ledge two steps wide three up the slope.
    const { bot } = botIn(world => {
        world.fill('air', [-8, -1, -8], [8, -1, 8]);
        for (let x = -8; x <= 8; x++) world.fill('stone', [x, -12, -8], [x, x - 1, 8]);
        world.fill('air', [3, 2, 3], [4, 3, 6]); world.fill('stone', [3, 1, 3], [4, 1, 6]);
    });
    const along = spotsFor(bot);
    assert.ok(along.length > 0);
    assert.ok(along.every(({ facing, foot }) => ['north', 'south'].includes(facing) || [3, 4].includes(foot.x)), 'along the slope every step is flat');
    const { bot: blocked } = botIn(world => {
        world.fill('stone', [-8, 0, -8], [8, 5, 8]);
        world.fill('air', [0, 0, 0], [0, 5, 0]);          // the shaft it stands in
        world.fill('air', [5, 0, 5], [5, 1, 6]);          // room for a bed, a low roof over it
        world.fill('air', [6, 0, -4], [6, 0, -3]);        // and none over this one to sleep in
    });
    const [spot, ...others] = spotsFor(blocked);
    assert.deepEqual([at(spot.foot), at(spot.head)].sort(), [[5, 0, 5], [5, 0, 6]]);
    assert.ok(others.every(({ foot }) => foot.x === 5), 'not where a block is right over it');
});

test('asleep in the open it is in no closed room, on Bedrock Edition too, where it reads as under its bed', () => {
    const { bot } = botIn(world => { world.fill('stone', [-8, -4, -8], [8, -2, 8]); world.set('red_bed', 0, 0, 0); });
    bot.entity.position.y = -1;
    assert.equal(closedRoom(bot), true, 'in the ground there, awake, it would be');
    bot.isSleeping = true;
    assert.equal(closedRoom(bot), false);
    assert.equal(inTheOpen(bot), true);
});
