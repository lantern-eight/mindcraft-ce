// SPDX-License-Identifier: CC0-1.0
// What is said of a player on the locator bar: the way, the size of the dot and the arrow, and never where they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrowOf, pointOf, readMark } from '../../src/agent/locator/bar.js';

const HERE = { x: 0, y: 64, z: 0 };
const at = (x, y, z) => ({ name: 'Sam', x, y, z });

test('the way and the size of the dot, with no number a person would not have', () => {
    assert.equal(readMark(at(100, 64, -100), HERE), 'north-east, within 180 blocks');
    assert.equal(readMark(at(0, 64, 200), HERE), 'south, about 200 blocks away');
    assert.equal(readMark(at(-250, 64, 0), HERE), 'west, about 250 blocks away');
    assert.equal(readMark(at(0, 64, -5000), HERE), 'north, over 280 blocks away');
});

test('an arrow shows only for one well over or under level', () => {
    assert.equal(arrowOf(at(20, 74, 0), HERE), null, 'a hill is no arrow');
    assert.equal(arrowOf(at(10, 80, 0), HERE), 'above');
    assert.equal(readMark(at(10, 20, 0), HERE), 'east, below you, within 180 blocks');
    assert.equal(readMark(at(0.5, 20, 0.5), HERE), 'straight below you, within 180 blocks');
    assert.equal(readMark(at(0.5, 64, 0.5), HERE), 'right where you are');
});

test('of one farther off only the chunk is known, or only the way', () => {
    assert.equal(readMark(at(8, null, -200), HERE), 'north, about 200 blocks away');
    const west = { name: 'Sam', heading: Math.PI / 2 };
    assert.equal(readMark(west, HERE), 'west, over 280 blocks away');
    const point = pointOf(west, HERE, 100);
    assert.deepEqual([Math.round(point.x), point.y, Math.round(point.z)], [-100, null, 0]);
    assert.equal(readMark({ name: 'Sam', heading: 0 }, HERE), 'south, over 280 blocks away');
});
