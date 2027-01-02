// SPDX-License-Identifier: CC0-1.0
// The mob reflex's moves that need no bot: the way away from several mobs at once, whether a wall the bot
// has seen hides it from a mob's eye, and where the nearest such cover is. Blocks come from a map, as they
// would from world.js's provider. Taking cover runs on a stand-in bot whose pathfinder is told what to say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import { lineBlocked } from '../../src/agent/perception/solid_line.js';
import { awayFrom, hiddenFrom, coverSpots, takeCover } from '../../src/agent/reflexes/moves.js';
import { GAME_VERSION } from '../helpers/game_version.js';

// A flat stone floor with its top at y 63, air above, and whatever `cells` changes. "x,y,z" -> name;
// null in `cells` means the bot doesn't know that cell.
function world(cells = {}) {
    return pos => {
        const key = `${pos.x},${pos.y},${pos.z}`;
        if (key in cells) return cells[key] === null ? null : { name: cells[key], boundingBox: /air|lava|water/.test(cells[key]) ? 'empty' : 'block', shapes: SHAPES[cells[key]] };
        return pos.y <= 63 ? { name: 'stone', boundingBox: 'block' } : { name: 'air', boundingBox: 'empty' };
    };
}
// What a block with a shape of its own fills of its cell, as the game's data has it.
const SHAPES = {
    oak_fence: [[0.375, 0, 0, 0.625, 1.5, 1]], // in a row along z
    dark_oak_fence: [[0.375, 0, 0.375, 0.625, 1.5, 0.625]], // a post on its own
    cobblestone_slab: [[0, 0, 0, 1, 0.5, 1]],
    oak_fence_gate: [], // open
};
// A wall two high along x = 3, from z = -1 to z = 1.
const wall = {};
for (let z = -1; z <= 1; z++) for (let y = 64; y <= 65; y++) wall[`3,${y},${z}`] = 'cobblestone';
const skeletonEye = { x: 10.5, y: 65.74, z: 0.5 };

test('away from two zombies at once is away from both, not from the nearer only', () => {
    const way = awayFrom({ x: 0, z: 0 }, [{ x: 3, z: 0 }, { x: 0, z: 3 }]);
    assert.ok(way.x < -0.6 && way.z < -0.6, JSON.stringify(way));
    assert.equal(awayFrom({ x: 0, z: 0 }, [{ x: 0, z: 0 }]), null, 'standing on it: no way away');
});

test('a wall the bot has seen blocks the line; air, or a cell never seen, does not', () => {
    const feet = { x: 0.5, y: 64, z: 0.5 };
    assert.equal(lineBlocked(world(wall), skeletonEye, { ...feet, y: 65.5 }), true);
    assert.equal(lineBlocked(world(), skeletonEye, { ...feet, y: 65.5 }), false, 'open ground');
    const unknown = Object.fromEntries(Object.keys(wall).map(key => [key, null]));
    assert.equal(lineBlocked(world(unknown), skeletonEye, { ...feet, y: 65.5 }), false, 'a wall it never saw is no cover');
    assert.equal(hiddenFrom(world(wall), skeletonEye, feet), true);
    // A wall one block high hides the chest, not the head.
    const low = Object.fromEntries(Object.entries(wall).filter(([key]) => key.includes(',64,')));
    assert.equal(hiddenFrom(world(low), skeletonEye, feet), false);
});

test('a block hides what it really fills: a slab the feet alone, an open gate nothing, a fence post the line it stands on', () => {
    const feet = { x: 0.5, y: 64, z: 0.5 };
    const of = (name, ys = [64, 65]) => Object.fromEntries([-1, 0, 1].flatMap(z => ys.map(y => [`3,${y},${z}`, name])));
    assert.equal(hiddenFrom(world(of('cobblestone_slab', [64])), skeletonEye, feet), false, 'a slab on the ground');
    assert.equal(hiddenFrom(world(of('cobblestone_slab')), skeletonEye, feet), false, 'slabs one over the other leave gaps');
    assert.equal(hiddenFrom(world(of('oak_fence_gate')), skeletonEye, feet), false);
    assert.equal(hiddenFrom(world(of('oak_fence')), skeletonEye, feet), true, 'a row of fences two high');
    // One fence post on its own: an arrow goes by on either side of it.
    const post = world({ '3,64,0': 'dark_oak_fence', '3,65,0': 'dark_oak_fence' });
    assert.equal(hiddenFrom(post, skeletonEye, feet), true);
    assert.equal(hiddenFrom(post, { ...skeletonEye, z: 0.95 }, { ...feet, z: 0.95 }), false);
});

test('the nearest cover is just behind the wall, on the far side from the skeleton', () => {
    const spots = coverSpots(world(wall), { x: 4.5, y: 64, z: 3.5 }, skeletonEye);
    assert.ok(spots.length > 0, 'some cover');
    const best = spots[0];
    assert.ok(best.x < 3, `behind the wall: ${JSON.stringify(best)}`);
    assert.ok(Math.abs(best.z) <= 1, `in its shadow: ${JSON.stringify(best)}`);
    assert.deepEqual(coverSpots(world(), { x: 4.5, y: 64, z: 3.5 }, skeletonEye), [], 'open ground: none');
});

test('cover is never a spot over lava', () => {
    const lava = { ...wall };
    for (let z = -1; z <= 1; z++) for (let x = -3; x <= 2; x++) lava[`${x},63,${z}`] = 'lava';
    const spots = coverSpots(world(lava), { x: 4.5, y: 64, z: 3.5 }, skeletonEye);
    assert.ok(spots.every(cell => !(cell.x <= 2 && cell.x >= -3 && Math.abs(cell.z) <= 1)), JSON.stringify(spots));
});

// A bot standing at `feet` that knows `cells`, and whose pathfinder does what `onGoal` says when it is given a goal.
function coverBot(cells, feet, onGoal) {
    const blocks = world(cells);
    const bot = Object.assign(new EventEmitter(), {
        registry: minecraftData(GAME_VERSION), entity: { position: feet, height: 1.8 },
        blockAt: pos => blocks({ x: Math.floor(pos.x), y: Math.floor(pos.y), z: Math.floor(pos.z) }),
        world: { getBlock: () => null }, inventory: { items: () => [] }, interrupt_code: false,
        clearControlStates() {},
        pathfinder: {
            goal: null, isMoving: () => false, movements: {}, setMovements(movements) { this.movements = movements; },
            setGoal(goal) { this.goal = goal; if (goal) setImmediate(() => onGoal(bot, goal)); },
        },
    });
    return bot;
}

test('beside a fence post an arrow goes past, the bot goes behind the wall instead of counting itself covered', async () => {
    const cells = { ...wall, '5,64,3': 'dark_oak_fence', '5,65,3': 'dark_oak_fence' };
    const bot = coverBot(cells, new Vec3(4.5, 64, 3.95), (bot, goal) => {
        const { x, y, z } = goal.goals[0];
        bot.entity.position = new Vec3(x + 0.5, y, z + 0.5);
        bot.pathfinder.goal = null;
    });
    const { ended } = await takeCover(bot, { eye: () => ({ x: 10.5, y: 65.74, z: 3.95 }), maxMs: 1000 });
    assert.equal(ended, 'covered');
    assert.ok(bot.entity.position.x < 3, `behind the wall: ${bot.entity.position}`);
});

test('on its way, the bot does not stop where only its middle is hidden', async () => {
    // At the corner of the wall the line to its middle is blocked, and half its body shows.
    const corner = new Vec3(2.5, 64, 1.9);
    assert.equal(hiddenFrom(world(wall), { ...skeletonEye, z: 1.9 }, corner), true);
    assert.equal(hiddenFrom(world(wall), { ...skeletonEye, z: 1.9 }, corner, { wide: true }), false);
    const bot = coverBot(wall, new Vec3(4.5, 64, 3.5), bot => {
        bot.entity.position = corner; // walking past it
        setTimeout(() => { bot.entity.position = new Vec3(2.5, 64, 0.5); bot.pathfinder.goal = null; }, 200);
    });
    bot.pathfinder.isMoving = () => Boolean(bot.pathfinder.goal);
    const { ended } = await takeCover(bot, { eye: () => ({ ...skeletonEye, z: 1.9 }), maxMs: 1000 });
    assert.equal(ended, 'covered');
    assert.equal(bot.entity.position.z, 0.5, 'it went on to the spot');
});

test('cover the pathfinder finds no way to ends the move at once, for the caller to back out instead', async () => {
    // Behind the wall, as the bot knows it, but with no way there (the far side of a pen wall, say): the
    // pathfinder says so and keeps its goal. Waiting on it ran the move out of time while a skeleton shot.
    const bot = coverBot(wall, new Vec3(4.5, 64, 3.5), bot => bot.emit('path_update', { status: 'noPath', path: [] }));
    const before = bot.pathfinder.movements;
    const started = Date.now();
    const { ended } = await takeCover(bot, { eye: () => skeletonEye, maxMs: 6000 });
    assert.equal(ended, 'no way there');
    assert.ok(Date.now() - started < 1000, `it gave up in ${Date.now() - started} ms`);
    assert.equal(bot.pathfinder.goal, null, 'and left the pathfinder with no goal');
    assert.ok(bot.pathfinder.movements === before, 'nor with the limits of a move that digs nothing');
});
