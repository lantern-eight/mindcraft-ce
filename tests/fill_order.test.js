// SPDX-License-Identifier: CC0-1.0
// A box filled by hand goes a layer at a time from the bottom, the cells farthest from the bot first, so no block
// set down stands between the bot and a cell still to fill (library/fill_order.js, core hook 80).
import test from 'node:test';
import assert from 'node:assert/strict';
import { clearOrder, fillOrder } from '../src/agent/library/fill_order.js';

const box = { min_x: 3, max_x: 4, min_y: 70, max_y: 71, min_z: -1, max_z: 0 };

test('each layer is filled before the one above it', () => {
    const ys = [...fillOrder(box, () => ({ x: 1.5, z: -0.5 }))].map(([, y]) => y);
    assert.deepEqual(ys, [70, 70, 70, 70, 71, 71, 71, 71]);
});

test('in a layer, the cells farthest from the bot come first', () => {
    const cells = [...fillOrder(box, () => ({ x: 1.5, z: 0 }))].slice(0, 4).map(([x, , z]) => [x, z]);
    assert.deepEqual(cells.slice(0, 2).map(([x]) => x), [4, 4]);
    assert.deepEqual(cells.slice(2).map(([x]) => x), [3, 3]);
});

test('where the bot stands is asked again as each layer starts', () => {
    let here = { x: 1.5, z: 0 };
    const order = fillOrder(box, () => here);
    const first = [...Array(4)].map(() => order.next().value);
    here = { x: 6.5, z: 0 };
    const second = [...Array(4)].map(() => order.next().value);
    assert.equal(first[0][0], 4);
    assert.equal(second[0][0], 3);
});

test('every cell of the box comes once', () => {
    const cells = [...fillOrder(box, () => ({ x: 0, z: 0 }))].map(cell => cell.join());
    assert.equal(cells.length, 8);
    assert.equal(new Set(cells).size, 8);
});

test('a tunnel is cleared from the end the bot stands at, the upper cell of each pair first', () => {
    const tunnel = { min_x: 1, max_x: 4, min_y: 10, max_y: 11, min_z: 0, max_z: 0 };
    assert.deepEqual([...clearOrder(tunnel, () => ({ x: 0.5, z: 0.5 }))].map(cell => cell.join()),
        ['1,11,0', '1,10,0', '2,11,0', '2,10,0', '3,11,0', '3,10,0', '4,11,0', '4,10,0']);
    assert.equal([...clearOrder(tunnel, () => ({ x: 6.5, z: 0.5 }))][0].join(), '4,11,0');
});

test('a tall box is cleared from the top down, every cell once', () => {
    const tall = { ...box, min_y: 66 };
    const cells = [...clearOrder(tall, () => ({ x: 1.5, z: 0 }))];
    assert.equal(new Set(cells.map(cell => cell.join())).size, 24);
    assert.ok(cells.slice(0, 12).every(([, y]) => y >= 69) && cells.slice(12).every(([, y]) => y < 69));
});
