// SPDX-License-Identifier: CC0-1.0
// Ways into a cave, found in the open cells a bot sees from outside: under ground, and far enough in that it gets dark. Run
// on the store alone, with the daylight made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openMemory } from '../../src/agent/memory/store.js';
import { createCaveOpenings } from '../../src/agent/memory/cave_openings.js';
import { tempDir } from '../helpers/temp_dir.js';

const OUTSIDE = { x: 0.5, y: 65.6, z: 0.5 };

/**
 * A hill with its foot at x 10, and a passage into it three cells wide, `long` blocks, each `slope` lower than the one before.
 * `look(from, to)` is a look round from outside that sees the passage's floor from one block in to another.
 */
function hill({ long = 20, slope = 0, roof = 'stone', baseDir = tempDir('caves-') } = {}) {
    const memory = openMemory({ baseDir, scope: 'local:55916/w1/overworld' });
    const found = [];
    const light = (x) => (x < 10 ? 15 : Math.max(0, 14 - (x - 10)));
    const openings = createCaveOpenings(memory, { skyAt: light, isSolid: name => name !== 'air' && name !== 'vine',
        isGround: name => ['stone', 'grass_block'].includes(name), onFound: opening => found.push(opening) });
    const look = (from, to, eye = OUTSIDE) => {
        const open = [];
        for (let x = from; x <= Math.min(to, 9 + long); x++) {
            for (let z = -1; z <= 1; z++) {
                const y = 64 - Math.max(0, x - 10) * slope;
                memory.cells.write(x, y - 1, z, 'stone');
                if (x >= 10) memory.cells.write(x, y + 3, z, roof);
                if (memory.cells.sawEmpty(x, y, z)) open.push(x, y, z);
            }
        }
        openings.looked(eye, open);
        openings.work(() => true);
    };
    return { memory, openings, found, look, baseDir };
}

test('a passage into a hill is an opening, at its mouth', () => {
    const { memory, found, look } = hill();
    look(4, 20);
    assert.deepEqual(found, [{ x: 10, y: 64, z: -1, down: false }]);
    assert.deepEqual(memory.places.openingsNear(OUTSIDE).map(({ x, distance }) => [x, Math.round(distance)]), [[10, 10]]);
});

test('one that leads down says so', () => {
    const { found, look } = hill({ slope: 1 });
    look(4, 22);
    assert.equal(found.length, 1);
    assert.equal(found[0].down, true);
});

test('a hollow or an overhang is none: it is not dark in there', () => {
    const { found, look } = hill({ long: 6 });
    look(4, 30);
    assert.deepEqual(found, []);
});

test('what stands under a roof of anything but ground is a house', () => {
    const { found, look } = hill({ roof: 'oak_planks' });
    look(4, 20);
    assert.deepEqual(found, []);
});

test('more of the same cave coming into view is no other opening, and neither is the same one after a restart', () => {
    const first = hill({ long: 40 });
    first.look(4, 17);
    first.look(18, 30);
    first.look(31, 49);
    assert.equal(first.found.length, 1);
    first.memory.save();
    const second = hill({ long: 40, baseDir: first.baseDir });
    assert.equal(second.memory.places.openingsNear(OUTSIDE).length, 1);
    // Another bot's view of it, from nearer by: the mouth is where it was.
    second.memory.cells.write(11, 64, 0, 'stone');
    second.look(9, 30);
    assert.deepEqual(second.found, []);
});

test('a bot that is in the dark itself looks for no way in', () => {
    const { found, look } = hill({ long: 40 });
    look(12, 40, { x: 20.5, y: 65.6, z: 0.5 });
    assert.deepEqual(found, []);
});

test('what the bot dug itself is no cave', () => {
    const { memory, found, look } = hill();
    for (let x = 10; x < 30; x++) for (let z = -1; z <= 1; z++) memory.cells.tag(x, 64, z, 'dug');
    look(4, 20);
    assert.deepEqual(found, []);
});

test('the work is done a little at a time', () => {
    const { memory, openings, found } = hill();
    const open = [];
    for (let x = 4; x < 24; x++) for (let z = -5; z <= 5; z++) { if (x >= 10) memory.cells.write(x, 67, z, 'stone'); memory.cells.sawEmpty(x, 64, z); open.push(x, 64, z); }
    openings.looked(OUTSIDE, open);
    let slices = 0;
    while (openings.busy && slices < 100) { let once = true; openings.work(() => { const go = once; once = false; return go; }); slices++; }
    assert.ok(slices > 1, 'in several slices');
    assert.equal(found.length, 1);
});
