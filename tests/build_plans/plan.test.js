// SPDX-License-Identifier: CC0-1.0
// A building plan read from the model's words, and the order its blocks go in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CELLS, cellsOf, floating, readParts } from '../../src/agent/build_plans/plan.js';
import { alongFromFar, layers, topFirst } from '../../src/agent/build_plans/order.js';

const CORNER = { x: 100, y: 64, z: -20 };
const cellsIn = text => cellsOf(readParts(text).parts, CORNER).cells;
const named = (cells, name) => cells.filter(cell => cell.name === name).length;
const at = (cells, x, y, z) => cells.find(cell => cell.x === CORNER.x + x && cell.y === CORNER.y + y && cell.z === CORNER.z + z);

test('parts are read, corners either way round, one a line or after a semicolon', () => {
    const { parts } = readParts('cobblestone 4 0 4 to 0 0 0; oak_door[facing=north] 2 1 4\nminecraft:Oak_Planks 0,1,0 to 4,3,4 walls');
    assert.deepEqual(parts, [
        { name: 'cobblestone', states: {}, from: [0, 0, 0], to: [4, 0, 4], shape: 'solid' },
        { name: 'oak_door', states: { facing: 'north' }, from: [2, 1, 4], to: [2, 1, 4], shape: 'solid' },
        { name: 'oak_planks', states: {}, from: [0, 1, 0], to: [4, 3, 4], shape: 'walls' },
    ]);
});

test('what can\'t be read is said, with the line it is in', () => {
    assert.match(readParts('').error, /no parts/);
    assert.match(readParts('stone 0 0 0; a big house').error, /"a big house"/);
    assert.match(readParts('stone 0 0 0 to 4 4 4 round').error, /"round"/);
    assert.match(readParts('oak_stairs[facing] 0 0 0').error, /oak_stairs/);
    assert.match(readParts('stone 1203 64 -88 to 1210 64 -80').error, /Count from the plan's corner/);
});

test('walls leave the inside open, a shell closes floor and ceiling too', () => {
    assert.equal(cellsIn('stone 0 0 0 to 4 2 4 walls').length, 16 * 3);
    assert.equal(cellsIn('stone 0 0 0 to 4 2 4 shell').length, 75 - 9);
    assert.equal(cellsIn('stone 0 0 0 to 4 2 4').length, 75);
});

test('a later part takes the place of an earlier one, and a door and a bed take the spot of their other half', () => {
    const cells = cellsIn('oak_planks 0 0 0 to 4 2 4 walls; oak_door[facing=north] 2 0 4; red_bed[facing=east] 1 0 1; stone 2 0 1');
    assert.equal(named(cells, 'oak_door'), 1);
    assert.equal(at(cells, 2, 0, 4).name, 'oak_door');
    assert.deepEqual([at(cells, 2, 1, 4).name, at(cells, 2, 1, 4).half], ['air', 'oak_door'], 'the door\'s upper half');
    assert.equal(at(cells, 2, 2, 4).name, 'oak_planks');
    assert.deepEqual([at(cells, 2, 0, 1).name, at(cells, 2, 0, 1).half], ['air', 'red_bed'], 'the bed\'s head');
    // A door written as its two halves is one door.
    assert.equal(named(cellsIn('oak_door 0 0 0 to 0 1 0'), 'oak_door'), 1);
});

test('a plan has a most it can hold', () => {
    assert.match(cellsOf(readParts('stone 0 0 0 to 40 9 40').parts, CORNER).error, new RegExp(String(MAX_CELLS)));
});

test('blocks that nothing holds up are found, in any order they could go in', () => {
    const ground = spot => spot.y < CORNER.y;
    assert.deepEqual(floating(cellsIn('stone 0 0 0 to 0 3 0; stone 1 3 0 to 5 3 0'), ground), [], 'an arm off a pillar');
    assert.equal(floating(cellsIn('stone 0 0 0; stone 0 2 0 to 3 2 0'), ground).length, 4);
    assert.deepEqual(floating(cellsIn('stone 0 5 0'), () => true), [], 'beside something that stands');
});

test('walls go up a layer at a time, and what hangs on them comes after the rest of its layer', () => {
    const cells = cellsIn('oak_door 0 0 0; torch 1 1 0; stone 2 0 0 to 2 1 0; short_grass 3 0 0').filter(({ name }) => name !== 'air');
    const flimsy = name => name === 'short_grass';
    assert.deepEqual(layers(cells, flimsy).map(layer => layer.map(cell => cell.name).sort()), [['stone'], ['oak_door', 'short_grass'], ['stone'], ['torch']]);
});

test('a layer is placed from its far side, and cleared from the top and the near side', () => {
    const cells = cellsIn('stone 0 0 0 to 2 1 0'), here = { x: 99, z: -20 };
    assert.deepEqual(alongFromFar(cells.filter(cell => cell.y === 64), here).map(cell => cell.x), [102, 101, 100]);
    assert.deepEqual(topFirst(cells, here).map(cell => [cell.x, cell.y]), [[100, 65], [101, 65], [102, 65], [100, 64], [101, 64], [102, 64]]);
});

test('the next block is the one nearest to the last, not the next farthest', () => {
    const cells = cellsIn('stone 0 0 0 to 3 0 0; stone 0 0 3 to 3 0 3'), order = alongFromFar(cells, { x: 102, z: -18.5 });
    assert.ok(order.every((cell, i) => !i || Math.abs(cell.x - order[i - 1].x) <= 1), JSON.stringify(order.map(({ x, z }) => [x, z])));
    assert.deepEqual(alongFromFar([], CORNER), []);
});

test('a door and a bed written down half by half are one block each', () => {
    const { parts } = readParts('oak_door[facing=north,half=lower] 2 1 4; oak_door[facing=north,half=upper] 2 2 4; white_bed[facing=south,part=foot] 1 1 1; white_bed[facing=south,part=head] 1 1 2; oak_door[half=upper] 9 2 4');
    assert.deepEqual(parts.map(({ name, states, from }) => [name, states.half ?? states.part, ...from]), [['oak_door', 'lower', 2, 1, 4], ['white_bed', 'foot', 1, 1, 1], ['oak_door', 'upper', 9, 2, 4]]);
});
