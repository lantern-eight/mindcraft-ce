// SPDX-License-Identifier: CC0-1.0
// What a look round tells out of memory: what stands about and the ways into a cave, of what it saw alone. Run on the store
// alone, with no game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openMemory } from '../../src/agent/memory/store.js';
import { landmarksSeen, openingsSeen } from '../../src/agent/memory/look_round.js';
import { CAVE, VILLAGE } from '../../src/agent/memory/sight_kinds.js';
import { tempDir } from '../helpers/temp_dir.js';

const HERE = { x: 8.5, y: 66, z: 8.5 };

/** A memory with `see(name, ...cells)`, and a clock. */
function world() {
    let t = 1000;
    const memory = openMemory({ baseDir: tempDir('look-round-'), scope: 'local:55916/w1/overworld', now: () => t });
    const see = (name, ...cells) => cells.forEach(([x, y, z]) => memory.places.noteThing(memory.things.see({ x, y, z }, name).thing));
    return { memory, see, at: time => { t = time; } };
}

test('what stands there is what was seen since the look began, the nearest kinds first', () => {
    const { memory, see, at } = world();
    see('white_bed', [20, 66, 8]);
    at(2000);
    see('chest', [8, 66, 0], [8, 66, 40]);
    see('oak_door', [9, 66, 8]);
    see('diamond_ore', [9, 66, 9]);
    see('furnace', [12, 66, 8]);
    const { text, spots } = landmarksSeen(memory, HERE, 1500);
    assert.equal(text, 'Standing there: 1 furnace 4 blocks east, 2 chest (the nearest 8 blocks north).');
    assert.deepEqual(spots.map(({ name, z }) => [name, z]), [['furnace', 8], ['chest', 0], ['chest', 40]]);
    assert.equal(landmarksSeen(memory, HERE, 3000), null);
});

test('no more kinds are told of than there is room for, and the rest are no spots of the answer', () => {
    const { memory, see } = world();
    for (const [i, name] of ['chest', 'furnace', 'loom', 'smoker', 'lectern', 'composter', 'barrel'].entries()) see(name, [10 + i, 66, 8]);
    const { text, spots } = landmarksSeen(memory, HERE, 0);
    assert.equal(text.split(', ').length, 5, text);
    assert.deepEqual(spots.map(({ name }) => name), ['chest', 'furnace', 'loom', 'smoker', 'lectern']);
});

test('a village is told of as one, with where it is, and what stands outside it by itself', () => {
    const { memory, see, at } = world();
    see('oak_door', [60, 66, 8]);
    at(2000);
    see('oak_door', [48, 66, 8]);
    see('white_bed', [52, 66, 10]);
    see('bell', [56, 66, 8]);
    see('chest', [8, 66, -30]);
    const { text, spots } = landmarksSeen(memory, HERE, 1500);
    assert.equal(text, 'Standing there: a village at 48, 66, 8, 40 blocks east; 1 chest 38 blocks north.');
    assert.deepEqual(spots.map(({ name, as }) => [name, as === VILLAGE]), [['oak_door', true], ['white_bed', true], ['bell', true], ['chest', false]]);
});

test('the ways into a cave it saw are told of with where they are, the nearest three', () => {
    const { memory, at } = world();
    memory.places.noteOpening({ x: 8, y: 66, z: 12 });
    at(2000);
    assert.equal(openingsSeen(memory, HERE, 1500), null);
    memory.places.noteOpening({ x: 30, y: 66, z: 8 });
    assert.equal(openingsSeen(memory, HERE, 1500).text, 'Cave openings: at 30, 66, 8, 22 blocks east.');
    for (const [x, y, down] of [[50, 80, false], [-30, 50, true], [90, 66, false]]) memory.places.noteOpening({ x, y, z: 8, down });
    const { text, spots } = openingsSeen(memory, HERE, 1500);
    assert.equal(text, 'Cave openings: at 30, 66, 8, 22 blocks east; at -30, 50, 8, 41 blocks west, below, going down; at 50, 80, 8, 44 blocks east, above.');
    assert.deepEqual(spots.map(({ x, as }) => [x, as === CAVE]), [[30, true], [-30, true], [50, true]]);
});
