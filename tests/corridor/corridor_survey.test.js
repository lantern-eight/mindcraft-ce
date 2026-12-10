// SPDX-License-Identifier: CC0-1.0
// The survey: what world memory holds of the ground round the bot, read into the tile map. Memory here is a
// handful of named blocks; nothing touches a game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memorySurvey } from '../../src/agent/corridor/survey.js';
import { createTileMap, UNSEEN, WATER } from '../../src/agent/corridor/tiles.js';
import { isPaved } from '../../src/agent/perception/ground.js';

/** World memory's cells, holding the blocks given as { 'x,y,z': name }. */
function memoryOf(blocks) {
    const list = Object.entries(blocks).map(([at, name]) => [...at.split(',').map(Number), name]);
    const cube = (x, y, z) => `${Math.floor(x / 16)},${Math.floor(y / 16)},${Math.floor(z / 16)}`;
    return {
        cells: {
            hasCells: (tx, cy, tz) => list.some(([x, y, z]) => cube(x, y, z) === `${tx},${cy},${tz}`),
            eachCell: (tx, cy, tz, each) => { for (const [x, y, z, name] of list) if (cube(x, y, z) === `${tx},${cy},${tz}`) each(x, y, z, name); },
        },
    };
}
const solid = name => !/^(air|water|lava|.*_slab)$/.test(name);

test('ground someone laid is told from the land: paths, planks, roads and slabs, in both editions\' names', () => {
    for (const name of ['dirt_path', 'grass_path', 'oak_planks', 'planks', 'cobblestone', 'stone_bricks', 'oak_slab', 'stone_block_slab2']) {
        assert.ok(isPaved(name), name);
    }
    for (const name of ['grass_block', 'dirt', 'stone', 'sand', 'gravel', 'mossy_cobblestone', 'oak_log']) assert.ok(!isPaved(name), name);
});

test('the survey marks the columns whose top is a path or a bridge, and a bridge of slabs over water is ground', () => {
    const blocks = {};
    for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) blocks[`${x},63,${z}`] = 'grass_block';
    for (let x = 0; x < 16; x++) blocks[`${x},63,4`] = 'dirt_path';        // a path along z 4
    for (let z = 8; z < 16; z++) blocks[`5,62,${z}`] = 'water';             // a stream under ...
    for (let z = 8; z < 16; z++) delete blocks[`5,63,${z}`];
    blocks['5,63,10'] = 'oak_slab';                                          // ... a slab bridge at z 10
    const map = createTileMap();
    const survey = memorySurvey({ getMemory: () => memoryOf(blocks), isSolid: solid });
    survey({ entity: { position: { x: 8, y: 64, z: 8 } } }, map);
    const tile = map.surveyOf(0, 0);
    assert.equal(tile.paved[4 * 16 + 3], 1, 'the path');
    assert.equal(tile.paved[2 * 16 + 3], 0, 'the grass beside it');
    assert.equal(tile.paved[10 * 16 + 5], 1, 'the slab of the bridge');
    assert.equal(tile.heights[10 * 16 + 5], 64);
    assert.equal(tile.wet[12 * 16 + 5], WATER, 'the stream beside the bridge');
    assert.equal(tile.paved[12 * 16 + 5], 0);
    assert.notEqual(tile.heights[0], UNSEEN);
});
