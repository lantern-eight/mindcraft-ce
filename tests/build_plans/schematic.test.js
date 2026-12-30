// SPDX-License-Identifier: CC0-1.0
// Saved buildings: read from the files other programs write, turned, and written as a plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { asLitematic, asSchem, asStructure } from '../helpers/schematic_files.js';
import { tempDir } from '../helpers/temp_dir.js';
import { cellsOf, readParts } from '../../src/agent/build_plans/plan.js';
import { asParts, frontOf, quartersTo, readSwaps, sizeOf, tidy, turned } from '../../src/agent/build_plans/schematic.js';
import { readSchematic } from '../../src/agent/build_plans/schematic_file.js';
import { openShelf } from '../../src/agent/build_plans/schematic_shelf.js';

const block = (x, y, z, name, states = {}) => ({ x, y, z, name, states });
const sorted = blocks => blocks.map(({ x, y, z, name, states }) => `${x},${y},${z} ${name} ${JSON.stringify(states)}`).sort();
const GAME = ['oak_planks', 'spruce_planks', 'oak_stairs', 'spruce_stairs', 'oak_slab', 'stone_brick_slab', 'stone_bricks', 'oak_door', 'spruce_door', 'white_bed', 'dirt', 'flower_pot', 'oak_fence', 'oak_log', 'stripped_oak_log', 'stripped_spruce_log', 'glass', 'chest', 'cobblestone', 'command_block', 'water'];
const has = name => GAME.includes(name);
/** A hut of 4 x 3 with its door to the south, as the game keeps it: with both halves of the door and every state. */
const HUT = [
    ...[0, 1, 2, 3].flatMap(x => [0, 1, 2].map(z => block(x, 0, z, 'cobblestone'))),
    ...[0, 1, 2, 3].flatMap(x => [0, 1, 2].flatMap(z => (x === 1 && z === 1) || (x === 2 && z === 1) || (x === 1 && z === 2) ? [] : [block(x, 1, z, 'oak_planks'), block(x, 2, z, 'oak_planks')])),
    block(1, 1, 2, 'oak_door', { facing: 'north', half: 'lower', hinge: 'left', open: 'false', powered: 'false' }),
    block(1, 2, 2, 'oak_door', { facing: 'north', half: 'upper', hinge: 'left', open: 'false', powered: 'false' }),
    ...[0, 1, 2, 3].map(x => block(x, 3, 0, 'oak_stairs', { facing: 'south', half: 'bottom', shape: 'straight', waterlogged: 'false' })),
    ...[0, 1, 2, 3].map(x => block(x, 3, 1, 'oak_slab', { type: 'double', waterlogged: 'false' })),
];

for (const [name, write] of Object.entries({
    'WorldEdit\'s .schem': blocks => asSchem(blocks), 'an older .schem': blocks => asSchem(blocks, 2), 'the structure block\'s .nbt': blocks => asStructure(blocks), 'the .nbt of Minecraft 26.4': blocks => asStructure(blocks, ['id', 'properties']),
    'a .litematic': blocks => asLitematic(blocks), 'a .litematic whose box counts backwards': blocks => asLitematic(blocks, { backwards: true }),
})) test(`${name} gives the blocks that were saved, without the air`, async () => {
    const { blocks, error } = await readSchematic(write(HUT));
    assert.equal(error, undefined);
    assert.deepEqual(sorted(blocks), sorted(HUT));
});

test('numbers of more than a byte are read', async () => {
    const many = Array.from({ length: 300 }, (_, i) => block(i % 20, 0, Math.floor(i / 20), `kind_${i}`));
    for (const file of [asSchem(many), asLitematic(many)]) assert.deepEqual(sorted((await readSchematic(file)).blocks), sorted(many));
});

test('a building saved with room round it is counted from its own corner', async () => {
    const { blocks } = await readSchematic(asSchem([block(5, 2, 7, 'glass'), block(6, 3, 7, 'glass')]));
    assert.deepEqual(blocks.map(({ x, y, z }) => [x, y, z]), [[0, 0, 0], [1, 1, 0]]);
});

test('a file that is none says so', async () => {
    assert.match((await readSchematic(Buffer.from('hello'))).error, /no schematic file/);
    assert.match((await readSchematic(gzipSync(Buffer.from('hello')))).error, /no schematic file/);
    assert.match((await readSchematic(asSchem([block(0, 0, 0, 'air')]))).error, /no blocks/);
});

test('only what a hand can place is kept, with the states a click gives', () => {
    const { blocks, leftOut } = tidy([
        ...HUT, block(1, 1, 1, 'white_bed', { facing: 'east', part: 'foot', occupied: 'false' }), block(2, 1, 1, 'white_bed', { facing: 'east', part: 'head', occupied: 'false' }),
        block(9, 0, 0, 'grass_block', { snowy: 'false' }), block(9, 1, 0, 'short_grass'), block(9, 1, 1, 'potted_poppy'), block(9, 1, 2, 'water', { level: '0' }), block(9, 1, 3, 'command_block', { facing: 'up' }),
        block(9, 2, 0, 'oak_fence', { north: 'true', waterlogged: 'false' }), block(9, 2, 1, 'stone_brick_slab', { type: 'double' }),
    ], { has });
    const at = (x, y, z) => blocks.find(each => each.x === x && each.y === y && each.z === z);
    assert.deepEqual(at(1, 1, 2), block(1, 1, 2, 'oak_door', { facing: 'north', half: 'lower' }));
    assert.equal(at(1, 2, 2), undefined);
    assert.deepEqual(at(0, 3, 0), block(0, 3, 0, 'oak_stairs', { facing: 'south', half: 'bottom' }));
    assert.deepEqual(at(0, 3, 1), block(0, 3, 1, 'oak_planks'));
    assert.deepEqual(at(9, 2, 1), block(9, 2, 1, 'stone_bricks'));
    assert.equal(at(2, 1, 1), undefined);
    assert.deepEqual([at(9, 0, 0).name, at(9, 1, 1).name, at(9, 1, 0)], ['dirt', 'flower_pot', undefined]);
    assert.deepEqual(at(9, 2, 0).states, {});
    assert.deepEqual(leftOut, { water: 1, command_block: 1 });
});

test('materials are swapped for others, all that is made of them', () => {
    const swaps = readSwaps('oak=spruce, cobblestone -> stone_bricks');
    const { blocks } = tidy([block(0, 0, 0, 'cobblestone'), block(1, 0, 0, 'oak_stairs', { facing: 'east' }), block(2, 0, 0, 'stripped_oak_log', { axis: 'y' }), block(3, 0, 0, 'oak_fence'), block(4, 0, 0, 'glass')], { has, swaps });
    assert.deepEqual(blocks.map(({ name }) => name), ['stone_bricks', 'spruce_stairs', 'stripped_spruce_log', 'oak_fence', 'glass']);
    assert.equal(readSwaps('oak'), null);
    assert.deepEqual(readSwaps(''), []);
});

test('a building is turned clockwise with everything in it', () => {
    const { blocks } = tidy(HUT, { has });
    assert.equal(frontOf(blocks), 'south');
    const west = turned(blocks, quartersTo('south', 'west'));
    assert.deepEqual(sizeOf(west), { x: 3, y: 4, z: 4 });
    assert.equal(frontOf(west), 'west');
    assert.deepEqual(west.find(({ name }) => name === 'oak_door'), block(0, 1, 1, 'oak_door', { facing: 'east', half: 'lower' }));
    assert.deepEqual(turned([block(0, 0, 0, 'oak_log', { axis: 'x' }), block(1, 0, 0, 'glass')], 1), [block(0, 0, 0, 'oak_log', { axis: 'z' }), block(0, 0, 1, 'glass')]);
    assert.deepEqual(sorted(turned(turned(blocks, 3), 1)), sorted(blocks));
    assert.equal(frontOf([block(0, 0, 0, 'glass')]), null);
});

test('written as a plan it makes the same blocks, in few parts, with the way to its door open', () => {
    const { blocks } = tidy(HUT, { has }), text = asParts(blocks), { parts, error } = readParts(text);
    assert.equal(error, undefined);
    assert.ok(parts.length <= 14, text);
    const { cells } = cellsOf(parts, { x: 0, y: 0, z: 0 });
    assert.deepEqual(sorted(cells.filter(({ name }) => name !== 'air')), sorted(blocks));
    assert.deepEqual(cells.filter(({ name, half }) => name === 'air' && !half).map(({ x, y, z }) => [x, y, z]), [[1, 1, 3], [1, 2, 3]]);
});

test('the shelf finds a file by its name however it is written, and says what is wrong with one', async () => {
    const dir = tempDir('schematics-'), shelf = openShelf(dir);
    await writeFile(path.join(dir, 'Medium_House.schem'), asSchem(HUT));
    await writeFile(path.join(dir, 'shed.txt'), '# a shed\noak_planks 2 0 2 to 4 2 4 shell\nair 3 1 4\n');
    await writeFile(path.join(dir, 'broken.nbt'), 'no');
    await writeFile(path.join(dir, 'long.schem'), asSchem([block(0, 0, 0, 'glass'), block(60, 0, 0, 'glass')]));
    await writeFile(path.join(dir, 'README.md'), 'not one');
    assert.deepEqual(await shelf.names(), ['Medium_House', 'broken', 'long', 'shed']);
    assert.equal((await shelf.read('medium house')).blocks.length, HUT.length);
    assert.equal((await shelf.read('Shed.txt')).blocks.length, 25);
    assert.match((await shelf.read('broken')).error, /"broken".*no schematic/);
    assert.match((await shelf.read('long')).error, /too large: 61 x 1 and 1 high, 2 blocks/);
    const { error, known } = await shelf.read('../secrets');
    assert.match(error, /no schematic/);
    assert.equal(known.length, 4);
    assert.deepEqual(await openShelf(path.join(dir, 'none')).names(), []);
});

test('the house that comes with it can be read and built', async () => {
    const { blocks: saved } = await readSchematic(await readFile(new URL('../../schematics/medium_house.nbt', import.meta.url)));
    const { blocks } = tidy(saved, { has: () => true });
    assert.deepEqual(sizeOf(blocks), { x: 13, y: 10, z: 11 });
    assert.equal(frontOf(blocks), 'south');
    assert.equal(readParts(asParts(blocks)).error, undefined);
});
