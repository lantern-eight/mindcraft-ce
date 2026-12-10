// SPDX-License-Identifier: CC0-1.0
// Where to stand to use a tool on a block: a spot within reach whose view of the block no known solid block
// cuts, never in the liquid, and above the surface of a liquid. Blocks come from a map, as they would from
// world.js's provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rayBlocked, standToUseGoal, clearAim } from '../src/agent/library/use_on_spot.js';

// Stone at and under y 63, air above, and whatever `cells` changes. "x,y,z" -> name; null: not known.
function world(cells = {}) {
    return pos => {
        const key = `${pos.x},${pos.y},${pos.z}`;
        if (key in cells) return cells[key] === null ? null : { name: cells[key], boundingBox: /air|lava|water/.test(cells[key]) ? 'empty' : 'block' };
        return pos.y <= 63 ? { name: 'stone', boundingBox: 'block' } : { name: 'air', boundingBox: 'empty' };
    };
}
// Lava sunk into the floor at x 10 to 12, z 0 to 2, and a wall two high along its south side, z -1.
function pool() {
    const cells = {};
    for (let x = 10; x <= 12; x++) for (let z = 0; z <= 2; z++) cells[`${x},63,${z}`] = 'lava';
    for (let x = 9; x <= 13; x++) for (const y of [64, 65]) cells[`${x},${y},-1`] = 'cobblestone';
    return world(cells);
}
const lava = { x: 12, y: 63, z: 0 };
const options = { reach: 4.2, liquid: true };

test('a wall between the eye and the block blocks the view; open air and other lava don\'t', () => {
    const blockAt = pool();
    assert.equal(rayBlocked(blockAt, { x: 12.5, y: 65.62, z: -1.5 }, { x: 12.5, y: 63.5, z: 0.5 }, lava), true, 'from behind the wall');
    assert.equal(rayBlocked(blockAt, { x: 9.5, y: 65.62, z: 1.5 }, { x: 12.5, y: 63.5, z: 0.5 }, lava), false, 'across the pool');
});

test('the spot behind the wall is no place to use the bucket from; the far side of the pool is', () => {
    const goal = standToUseGoal(pool(), lava, options);
    assert.equal(goal.isEnd({ x: 12, y: 64, z: -2 }), false, 'behind the wall');
    assert.equal(goal.isEnd({ x: 9, y: 64, z: 1 }), true, 'beside the pool, across it');
});

test('never standing in the liquid, never out of reach, never below its surface', () => {
    const goal = standToUseGoal(pool(), lava, options);
    assert.equal(goal.isEnd({ x: 11, y: 63, z: 0 }), false, 'in the lava');
    assert.equal(goal.isEnd({ x: 4, y: 64, z: 1 }), false, 'too far');
    const low = standToUseGoal(pool(), { x: 12, y: 66, z: 0 }, options);
    assert.equal(low.isEnd({ x: 9, y: 64, z: 0 }), false, 'its eye under the surface of a pool above it');
    assert.ok(goal.heuristic({ x: 2, y: 64, z: 1 }) > 0 && goal.heuristic({ x: 9, y: 64, z: 1 }) === 0);
});

test('a line that grazes the corner of a wall counts as blocked; aiming at the surface of a sunk pool clears it', () => {
    const blockAt = pool();
    const eye = { x: 9.5, y: 65.62, z: 1.5 };
    // Low over the rim, a line to the near edge of the lava's surface passes just over the corner of the stone.
    const from = { x: 8.5, y: 64.5, z: 1.5 }, to = { x: 10.3, y: 63.99, z: 1.5 }, cell = { x: 10, y: 63, z: 1 };
    assert.equal(rayBlocked(blockAt, from, to, cell), false, 'a thin line just misses it');
    assert.equal(rayBlocked(blockAt, from, to, cell, { margin: 0.1 }), true, 'with room either side it doesn\'t');
    const aim = clearAim(blockAt, eye, lava, true);
    assert.ok(aim && aim.y > 63.5, 'it aims at the surface');
});

// The survival scene's pool behind a doorway: cobblestone round a pool of water at x 10 to 12, z 0 to 2, a
// corridor along z -2 and down x 8, and a doorway at x 9, z 1 between the corridor and the pool.
function doorway() {
    const cells = {};
    for (let x = 6; x <= 17; x++) for (let z = -3; z <= 4; z++) for (const y of [64, 65]) cells[`${x},${y},${z}`] = 'cobblestone';
    for (let x = 10; x <= 12; x++) for (let z = 0; z <= 2; z++) {
        cells[`${x},63,${z}`] = 'water';
        for (const y of [64, 65]) cells[`${x},${y},${z}`] = 'air';
    }
    for (const y of [64, 65]) {
        for (let x = 8; x <= 16; x++) cells[`${x},${y},-2`] = 'air';
        for (let z = -1; z <= 1; z++) cells[`8,${y},${z}`] = 'air';
        cells[`9,${y},1`] = 'air';
    }
    return world(cells);
}

test('a spot whose view of the block holds only from the middle of its cell is no spot when the walk may stop off it', () => {
    const blockAt = doorway(), water = { x: 11, y: 63, z: 0 };
    const middleOnly = standToUseGoal(blockAt, water, { reach: 4.2, liquid: true });
    const anywhere = standToUseGoal(blockAt, water, { reach: 4.2, liquid: true, anywhereInCell: true });
    assert.equal(middleOnly.isEnd({ x: 8, y: 64, z: 1 }), true, 'behind the doorway, from the middle of the cell');
    assert.equal(anywhere.isEnd({ x: 8, y: 64, z: 1 }), false, 'a quarter of a block off the middle, the doorway\'s post is in the way');
    assert.equal(anywhere.isEnd({ x: 9, y: 64, z: 1 }), true, 'in the doorway, from anywhere in it');
});
