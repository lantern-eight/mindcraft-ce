// SPDX-License-Identifier: CC0-1.0
// The picture of what the bot remembers, seen from above (src/agent/memory/from_above.js), as the MindServer page draws it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromAbove, MAX_RADIUS } from '../../src/agent/memory/from_above.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { tempDir } from '../helpers/temp_dir.js';

const open = () => openMemory({ baseDir: tempDir('from-above-'), scope: 'test/overworld' });
/** What a picture shows at a spot: its block and height, or null for one never seen. */
function reader(picture) {
    const blocks = Buffer.from(picture.blocks, 'base64'), heights = Buffer.from(picture.heights, 'base64');
    return (x, z) => {
        const i = (z - picture.z) * picture.size + x - picture.x;
        return blocks[i] ? [picture.names[blocks[i] - 1], heights.readInt16LE(2 * i)] : null;
    };
}

test('each column shows the highest block the bot saw there, and one it never saw stays empty', async () => {
    const memory = open();
    memory.cells.write(0, 63, 0, 'grass_block');
    memory.cells.write(1, 63, 0, 'grass_block');
    memory.cells.write(1, 90, 0, 'oak_leaves');
    memory.cells.write(-5, -30, -7, 'deepslate');
    memory.cells.write(2, 70, 0, 'stone');
    memory.cells.write(2, 70, 0, 'air');
    memory.cells.write(2, 60, 0, 'water');
    const picture = await fromAbove(memory, { x: 0.5, y: 64, z: 0.5 }, { radius: 20 });
    const at = reader(picture);
    assert.equal(picture.size, 41);
    assert.deepEqual([at(0, 0), at(1, 0), at(2, 0), at(-5, -7), at(3, 3)], [['grass_block', 63], ['oak_leaves', 90], ['water', 60], ['deepslate', -30], null]);
    assert.equal(picture.seen, 4);
});

test('cut at a height, it looks under what is above', async () => {
    const memory = open();
    memory.cells.write(0, 90, 0, 'stone');
    memory.cells.write(0, 40, 0, 'gravel');
    const at = reader(await fromAbove(memory, { x: 0, y: 41, z: 0 }, { radius: 16, top: 43 }));
    assert.deepEqual(at(0, 0), ['gravel', 40]);
});

test('the ways walked and the places known within it are in it, a told place marked as such', async () => {
    const memory = open();
    for (let x = 0; x <= 12; x += 2) memory.trail.visit({ x, y: 64, z: 0 });
    memory.places.remember('home', { x: 3, y: 64, z: 3 });
    memory.places.tell('village', { x: -10, y: null, z: 5 }, { by: 'Steve' });
    memory.places.tell('far away', { x: 900, y: null, z: 5 }, { by: 'Steve' });
    const { trail, places } = await fromAbove(memory, { x: 0, y: 64, z: 0 }, { radius: 16 });
    assert.ok(trail.length >= 2 && trail.every(line => line.length === 4 && line[1] === 0), JSON.stringify(trail));
    assert.equal(new Set(trail.map(line => [Math.min(line[0], line[2]), Math.max(line[0], line[2])].join())).size, trail.length, 'a way walked both ways is one line');
    assert.deepEqual(places.map(({ name, told }) => [name, told]).sort(), [['home', false], ['village', true]]);
});

test('its size has a limit, and reading it gives way to the bot', async () => {
    const memory = open();
    for (let x = -100; x < 100; x += 4) for (let z = -100; z < 100; z += 4) memory.cells.write(x, 64, z, 'grass_block');
    let rests = 0, time = 0;
    const picture = await fromAbove(memory, { x: 0, y: 64, z: 0 }, { radius: 5000, now: () => (time += 3), rest: async () => { rests++; } });
    assert.equal(picture.size, 2 * MAX_RADIUS + 1);
    assert.ok(rests > 20, `${rests} rests`);
    assert.ok(JSON.stringify(picture).length < 120000);
    assert.equal((await fromAbove(memory, { x: 0, y: 64, z: 0 }, { radius: NaN })).size, 97);
});
