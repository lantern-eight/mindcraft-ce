// SPDX-License-Identifier: CC0-1.0
// Which hanging icicles a light brings down, and where they land: src/agent/library/icicle_falls.js.
//
// The numbers are the game's, seen on a Java 26.4 server: a piece breaks off at block light 5 in its own cell,
// the piece against the roof never does, and light falls by one a block and stops at stone.

import test from 'node:test';
import assert from 'node:assert/strict';
import { MELT_LIGHT, lightFrom, canFall, broughtDown, cellsUnder } from '../src/agent/library/icicle_falls.js';

// A world of named cells: 'I' a hanging icicle piece, '#' stone, '~' water, anything else open.
function worldOf(cells = {}) {
    const at = (x, y, z) => cells[`${x},${y},${z}`];
    return {
        cells,
        hangsAt: (x, y, z) => at(x, y, z) === 'I',
        opacityAt: (x, y, z) => ({ '#': 15, '~': 1 })[at(x, y, z)] ?? 0,
        openAt: (x, y, z) => at(x, y, z) === undefined,
    };
}
// An icicle `length` long hanging from a roof at `top`, a floor `drop` cells under its tip.
function hang(cells, x, top, z, length, drop = 3) {
    cells[`${x},${top + 1},${z}`] = '#';
    for (let i = 0; i < length; i++) cells[`${x},${top - i},${z}`] = 'I';
    cells[`${x},${top - length - drop},${z}`] = '#';
    return Array.from({ length }, (_, i) => ({ x, y: top - i, z }));
}

test('a torch lights 14 where it stands and one less each block, round a wall and not through it', () => {
    const open = lightFrom({ x: 0, y: 0, z: 0 }, 14, () => 0);
    assert.equal(open.get('0,0,0'), 14);
    assert.equal(open.get('9,0,0'), 5);
    assert.equal(open.get('4,3,2'), 5, 'steps along the grid, not a straight line');
    assert.equal(open.has('10,0,0'), false, 'under 5 is not followed');
    // a wall across x=2, open only at z=3: the cell behind it is reached the long way round
    const wall = (x, y, z) => (x === 2 && z !== 3 ? 15 : 0);
    const round = lightFrom({ x: 0, y: 0, z: 0 }, 14, wall);
    assert.equal(round.has('2,0,0'), false, 'stone takes all of it');
    assert.equal(round.get('3,0,0'), 14 - 9, 'three over, through the gap, three back');
    assert.equal(lightFrom({ x: 0, y: 0, z: 0 }, 14, (x) => (x === 2 ? 15 : 0)).has('3,0,0'), false, 'a wall with no gap');
    // water and ice (which take 1) cost a step what air costs it; a block that takes more costs that much
    assert.equal(lightFrom({ x: 0, y: 0, z: 0 }, 14, (x) => (x > 0 ? 1 : 0)).get('4,0,0'), 10);
    assert.equal(lightFrom({ x: 0, y: 0, z: 0 }, 14, (x) => (x === 1 ? 4 : 0)).get('2,0,0'), 9);
    assert.equal(lightFrom({ x: 0, y: 0, z: 0 }, 4, () => 0).size, 0, 'a light under 5 melts nothing');
});

test('the piece against the roof never falls; every piece under it can', () => {
    const cells = {};
    hang(cells, 0, 10, 0, 1);
    hang(cells, 5, 10, 0, 3);
    const world = worldOf(cells);
    assert.equal(canFall(world, 0, 10, 0), false, 'one long: nothing to fall');
    assert.equal(canFall(world, 5, 10, 0), false, 'the root of three');
    assert.equal(canFall(world, 5, 9, 0), true);
    assert.equal(canFall(world, 5, 8, 0), true);
    assert.equal(canFall(world, 5, 7, 0), false, 'air under the tip');
});

test('where the block says whether it holds to the roof, that is what counts, not what is over it', () => {
    // Bedrock's rule: the root of an icicle set by a command holds to nothing and falls whole.
    const cells = {};
    hang(cells, 0, 10, 0, 2);
    hang(cells, 5, 10, 0, 1);
    const holding = new Map([['0,10,0', true], ['0,9,0', false], ['5,10,0', false]]);
    const world = { ...worldOf(cells), holdsAt: (x, y, z) => holding.get(`${x},${y},${z}`) ?? null };
    assert.equal(canFall(world, 0, 10, 0), false, 'the root holds');
    assert.equal(canFall(world, 0, 9, 0), true);
    assert.equal(canFall(world, 5, 10, 0), true, 'one long, and holding to nothing');
    assert.equal(canFall({ ...world, holdsAt: () => null }, 5, 10, 0), false, 'not known: by its place');
});

test('a light brings down the pieces it lights to 5 or more, and no others', () => {
    const cells = {};
    const single = hang(cells, 1, 4, 0, 1);
    const near = hang(cells, 3, 4, 0, 2);          // tip at 3,3,0
    const edge = hang(cells, 6, 4, 0, 2);          // tip at 6,3,0: 6 + 3 = 9 steps from the torch, light 5
    const far = hang(cells, 7, 4, 0, 2);           // tip at 7,3,0: 10 steps, light 4
    const world = worldOf(cells);
    const icicles = [...single, ...near, ...edge, ...far];
    const down = broughtDown({ x: 0, y: 0, z: 0 }, 14, icicles, world);
    assert.deepEqual(down.map(p => `${p.x},${p.y},${p.z}:${p.light}`), ['3,3,0:8', '6,3,0:5'], 'nearest first');
    assert.equal(MELT_LIGHT, 5);
    // a soul torch gives 10: it reaches five steps
    assert.deepEqual(broughtDown({ x: 3, y: 0, z: 0 }, 10, icicles, world).map(p => `${p.x},${p.y},${p.z}`), ['3,3,0']);
    assert.deepEqual(broughtDown({ x: 0, y: 0, z: 0 }, 14, [], world), []);
    assert.deepEqual(broughtDown({ x: 0, y: 0, z: 0 }, 14, single, world), [], 'only single icicles: no torch is refused for them');
});

test('a wall between the light and the icicle keeps it up, and an unseen cell does not', () => {
    const cells = {};
    const icicle = hang(cells, 4, 2, 0, 2);        // tip at 4,1,0
    for (let y = -2; y <= 4; y++) for (let z = -6; z <= 6; z++) cells[`2,${y},${z}`] = '#';
    for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) { cells[`${x},-3,${z}`] = '#'; cells[`${x},5,${z}`] = '#'; }
    assert.deepEqual(broughtDown({ x: 0, y: 0, z: 0 }, 14, icicle, worldOf(cells)), [], 'the way round the wall is too long');
    // the same wall with a cell the bot never saw in it: light is taken to pass
    delete cells['2,1,0'];
    assert.deepEqual(broughtDown({ x: 0, y: 0, z: 0 }, 14, icicle, worldOf(cells)).map(p => `${p.x},${p.y},${p.z}`), ['4,1,0']);
});

test('a piece lands straight under the tip: every open cell down to the floor is where it hits', () => {
    const cells = {};
    hang(cells, 0, 10, 0, 3, 4);                    // pieces 10, 9, 8; open 7..4; floor at 3
    const world = worldOf(cells);
    assert.deepEqual(cellsUnder({ x: 0, y: 9, z: 0 }, world).map(c => c.y), [7, 6, 5, 4], 'from under the tip, whichever piece goes');
    assert.deepEqual(cellsUnder({ x: 0, y: 8, z: 0 }, world).map(c => c.y), [7, 6, 5, 4]);
    cells['0,7,0'] = '#';
    assert.deepEqual(cellsUnder({ x: 0, y: 8, z: 0 }, worldOf(cells)), [], 'a tip resting on a block breaks where it is');
});
