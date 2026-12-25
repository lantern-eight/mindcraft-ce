// SPDX-License-Identifier: CC0-1.0
// The Map section (src/mindcraft/public/panels_map.js): the picture from the bot's memory, made into colors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageFunctions, pageText } from '../helpers/page_script.js';
import { fromAbove } from '../../src/agent/memory/from_above.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { tempDir } from '../helpers/temp_dir.js';

const colors = { grass_block: [100, 100, 100], water: [0, 0, 200] };

test('a picture reads back as it was sent, and only what was seen has a color, lighter going up and darker going down', async () => {
    const memory = openMemory({ baseDir: tempDir('page-map-'), scope: 'test/overworld' });
    for (const [z, y] of [[0, 64], [1, 65], [2, 63], [3, 63]]) memory.cells.write(0, y, z, 'grass_block');
    memory.cells.write(5, -20, 0, 'water');
    const { readPicture, mapPixels } = pageFunctions(pageText('panels_map.js'), ['readPicture', 'mapPixels'], { blockColor: name => colors[name] });
    const picture = readPicture(await fromAbove(memory, { x: 0, y: 64, z: 0 }, { radius: 16 }));
    const pixels = mapPixels(picture);
    const at = (x, z) => [...pixels.slice(4 * ((z + 16) * 33 + x + 16), 4 * ((z + 16) * 33 + x + 16) + 4)];
    assert.deepEqual([at(0, 0), at(0, 1), at(0, 2), at(0, 3)], [[100, 100, 100, 255], [112, 112, 112, 255], [82, 82, 82, 255], [100, 100, 100, 255]]);
    assert.deepEqual(at(5, 0), [0, 0, 200, 255]);
    assert.equal(picture.heights[(0 + 16) * 33 + 5 + 16], -20, 'below zero too');
    assert.deepEqual(at(6, 0), [0, 0, 0, 0]);
});

test('with world memory off the section says so, and asks the bot nothing', () => {
    const said = [];
    const { loadMap } = pageFunctions(pageText('panels_map.js'), ['loadMap'], {
        window: { lastStates: { Andy: { answers: { rate_call: null } } } }, mapMessage: (_n, text) => said.push(text), mapAsked: {},
        socket: { emit() { throw new Error('asked'); } }, agentEl: () => null });
    loadMap('Andy');
    assert.match(said[0], /World memory is off/);
});
