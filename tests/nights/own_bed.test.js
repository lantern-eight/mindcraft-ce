// SPDX-License-Identifier: CC0-1.0
// Which bed the bot lies down in: its own, then the nearest that is nobody's it knows of, then one in a village.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bedOrder } from '../../src/agent/nights/own_bed.js';

// A bed with its foot at `x` and its head a block south.
const bed = x => [{ x, y: 64, z: 0 }, { x, y: 64, z: 1 }];
const beds = [bed(2), bed(6), bed(12)];

test('with nothing known of any, the nearest comes first', () => {
    assert.deepEqual(bedOrder(beds, {}), [0, 1, 2]);
    assert.deepEqual(bedOrder([], {}), []);
});

test('the bed it comes back at is first, whichever half of it is remembered', () => {
    for (const home of bed(12)) assert.deepEqual(bedOrder(beds, { home }), [2, 0, 1]);
    assert.deepEqual(bedOrder(beds, { home: { x: 12, y: 65, z: 0 } }), [0, 1, 2], 'a bed a floor up is another');
});

test('a bed it set up itself comes after that one, and before the rest', () => {
    const own = cell => cell.x === 6 && cell.z === 1;
    assert.deepEqual(bedOrder(beds, { own }), [1, 0, 2]);
    assert.deepEqual(bedOrder(beds, { own, home: { x: 12, y: 64, z: 0 } }), [2, 1, 0]);
});

test('beds near a villager or a village bell come last, but the bot\'s own', () => {
    const villagers = [{ x: -10, y: 70, z: 0 }]; // twelve blocks from the first bed, sixteen from the second
    assert.deepEqual(bedOrder(beds, { villagers }), [2, 0, 1]);
    assert.deepEqual(bedOrder([bed(2), bed(60)], { bells: [{ x: -20, y: 64, z: 0 }] }), [1, 0]);
    assert.deepEqual(bedOrder(beds, { villagers, home: { x: 2, y: 64, z: 0 } }), [0, 2, 1]);
});
