// SPDX-License-Identifier: CC0-1.0
// What came into view that a player would remark on: one note for what lies together, told once, as it then stands. Run on
// the store alone, with no game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openMemory } from '../../src/agent/memory/store.js';
import { createSights } from '../../src/agent/memory/sights.js';
import { kindOf, startsPlace } from '../../src/agent/memory/kinds.js';
import { CAVE, VILLAGE } from '../../src/agent/memory/sight_kinds.js';
import { tempDir } from '../helpers/temp_dir.js';

const HERE = { x: 0.5, y: 64, z: 0.5 };

/** A memory and its sights, with `see` for what comes into view and `told` for what a model then reads, from `HERE` or elsewhere. */
function world({ baseDir = tempDir('sights-') } = {}) {
    let t = 1_000_000;
    const now = () => t;
    const memory = openMemory({ baseDir, scope: 'local:55916/w1/overworld', now });
    const sights = createSights(memory, { now });
    const see = (name, ...cells) => {
        for (const [x, y, z] of cells) {
            const before = memory.cells.write(x, y, z, name);
            if (startsPlace(kindOf(name))) memory.places.noteThing(memory.things.see({ x, y, z }, name).thing);
            if (before === null) sights.saw(x, y, z, name);
        }
    };
    const told = ({ after = 10_000, here = HERE } = {}) => {
        t += after;
        const notes = sights.fresh(), lines = Map.groupBy(notes, ({ line }) => line);
        return [...lines].map(([line, same]) => line(same.map(({ what }) => what), here)?.text).filter(Boolean);
    };
    /** What who reads `text` is told under it, and who doesn't. */
    const toldUnder = text => {
        const notes = sights.fresh(), words = list => list.map(({ line, what }) => line([what], HERE)?.text).filter(Boolean);
        return [words(notes.filter(({ said }) => said !== text)), words(notes)];
    };
    return { memory, sights, see, told, toldUnder, baseDir, wait: ms => { t += ms; } };
}
const row = (x, y, z, n) => Array.from({ length: n }, (_, i) => [x + i, y, z]);

test('a vein is told of once, with how much of it was seen and where its nearest block is', () => {
    const { see, told } = world();
    see('iron_ore', ...row(0, 54, -12, 3));
    see('deepslate_iron_ore', [1, 53, -12]);
    assert.deepEqual(told({ after: 1000 }), [], 'it may not all be in view yet');
    assert.deepEqual(told({ after: 1000 }), ['You came across 4 iron_ore at 0, 54, -12: 15 blocks north, below.']);
    see('iron_ore', ...row(3, 54, -12, 5), ...row(10, 54, -20, 2));
    assert.deepEqual(told(), [], 'more of the same vein is no news');
    see('iron_ore', [60, 64, 0]);
    assert.deepEqual(told(), ['You came across iron_ore at 60, 64, 0: 60 blocks east.'], 'another vein is');
});

test('several of a kind share a line, and each kind has its own', () => {
    const { see, told } = world();
    see('coal_ore', ...row(20, 64, 0, 4), ...row(80, 64, 0, 2), [-90, 64, 0]);
    see('diamond_ore', [0, 50, 0]);
    assert.deepEqual(told(), [
        'You came across 7 coal_ore in 3 places, the nearest at 20, 64, 0: 20 blocks east.',
        'You came across diamond_ore at 0, 50, 0: 14 blocks below.',
    ]);
});

test('two sights that turn out to be one are told of as one, and no more once either was told', () => {
    const { see, told } = world();
    see('lava', ...row(0, 40, 0, 6), ...row(40, 40, 0, 6), ...row(20, 40, 0, 6));
    assert.deepEqual(told(), ['You came across a lava lake, 18 blocks of it seen, at 0, 40, 0: 24 blocks below.']);
    see('lava', ...row(100, 40, 0, 2));
    assert.deepEqual(told(), ['You came across lava at 100, 40, 0: 103 blocks east, below.']);
    see('lava', ...row(60, 40, 0, 5), ...row(80, 40, 0, 5));
    assert.deepEqual(told(), [], 'the lake reaches over to that');
});

test('digging along ore brings no note at each step', () => {
    const { see, told } = world();
    let notes = 0;
    for (let x = 0; x < 120; x += 2) { see('coal_ore', [x, 12, 0], [x, 13, 1]); notes += told({ after: 3000 }).length; }
    assert.equal(notes, 1);
});

test('what memory has some of already is no news, so not after a restart either', () => {
    const first = world();
    first.see('chest', [10, 64, 0]);
    first.see('iron_ore', ...row(0, 54, -12, 3));
    assert.equal(first.told().length, 2);
    first.memory.save();
    const { see, told } = world({ baseDir: first.baseDir });
    see('chest', [14, 64, 0]);
    see('red_bed', [12, 64, 3]);
    see('iron_ore', [3, 54, -12]);
    assert.deepEqual(told(), []);
    see('red_bed', [90, 64, 0]);
    assert.deepEqual(told(), ['You came across red_bed at 90, 64, 0: 90 blocks east.']);
});

test('a house known before that turns out to stand in a village is told of as that, and a village known before is not', () => {
    const first = world();
    first.see('oak_door', [10, 64, 0]);
    assert.equal(first.told().length, 1);
    first.memory.save();
    const second = world({ baseDir: first.baseDir });
    second.see('oak_door', [20, 64, 0]);
    assert.deepEqual(second.told(), [], 'two houses');
    second.see('white_bed', [24, 64, 0]);
    second.see('bell', [30, 64, 0]);
    assert.deepEqual(second.told(), ['You came across a village at 20, 64, 0: 20 blocks east.']);
    second.see('oak_door', [44, 64, 0], [60, 64, 0]);
    assert.deepEqual(second.told(), []);
    second.memory.save();
    const third = world({ baseDir: first.baseDir });
    third.see('oak_door', [76, 64, 0], [80, 64, 0], [84, 64, 0]);
    assert.deepEqual(third.told(), [], 'the far end of it, with the bell out of reach');
});

test('the bot\'s own blocks are no sight, and keep nobody else\'s from being one', () => {
    const { memory, see, told } = world();
    memory.cells.tag(5, 64, 0, 'kept');
    memory.cells.tag(6, 64, 0, 'placed');
    see('chest', [5, 64, 0]);
    see('crafting_table', [6, 64, 0]);
    assert.deepEqual(told(), []);
    see('barrel', [16, 64, 0]);
    assert.deepEqual(told(), ['You came across barrel at 16, 64, 0: 16 blocks east.']);
});

test('a portal in a frame the bot built is its own', () => {
    const { memory, see, told } = world();
    for (let y = 63; y <= 67; y++) memory.cells.tag(4, y, 0, 'placed');
    see('nether_portal', [5, 64, 0], [5, 65, 0], [6, 64, 0]);
    assert.deepEqual(told(), []);
    see('nether_portal', [50, 64, 0], [50, 65, 0]);
    assert.deepEqual(told(), ['You came across a nether portal at 50, 64, 0: 50 blocks east.']);
});

test('what is gone by the time it would be told is left out', () => {
    const { memory, see, told } = world();
    see('iron_ore', [4, 64, 0], [5, 64, 0]);
    see('diamond_ore', [9, 64, 0]);
    memory.cells.write(4, 64, 0, 'air');
    memory.cells.write(9, 64, 0, 'air');
    assert.deepEqual(told(), ['You came across iron_ore at 5, 64, 0: 5 blocks east.']);
});

test('houses with people or a bell are a village, told of once', () => {
    const { memory, see, told } = world();
    see('oak_door', [30, 64, 0], [40, 64, 10]);
    see('composter', [44, 64, 0]);
    assert.deepEqual(told({ after: 2000 }), [], 'houses come into view one by one');
    see('white_bed', [34, 64, 4]);
    see('bell', [36, 64, 0]);
    assert.deepEqual(told({ after: 7000 }), ['You came across a village at 30, 64, 0: 30 blocks east.']);
    see('oak_door', ...row(50, 64, 20, 4));
    assert.deepEqual(told(), []);
    assert.equal(memory.things.count('oak_door'), 6);
});

test('a place of which more keeps coming into view is told of once there is no more, or after a while', () => {
    const walkUp = (...names) => {
        const { see, told } = world(), notes = [];
        for (const [i, name] of names.entries()) { see(name, [30 + 6 * i, 64, 0]); notes.push(...told({ after: 6000 })); }
        return notes;
    };
    assert.deepEqual(walkUp('oak_door', 'oak_door', 'white_bed', 'composter', 'bell'), ['You came across a village at 30, 64, 0: 30 blocks east.'],
        'a village is known for one at once, and its first house was not told of by itself');
    assert.deepEqual(walkUp(...Array(5).fill('oak_door')), []);
    assert.deepEqual(walkUp(...Array(9).fill('oak_door')), ['You came across 7 oak_door at 30, 64, 0: 30 blocks east.']);
});

test('a house that turns out to stand in a village is told of again, as that', () => {
    const { memory, see, told } = world();
    see('oak_door', [30, 64, 0]);
    assert.deepEqual(told(), ['You came across oak_door at 30, 64, 0: 30 blocks east.']);
    memory.things.setHerds(2, 4, 0, [{ kind: 'villager', count: 3, x: 40, y: 64, z: 4 }]);
    see('oak_door', [40, 64, 10]);
    see('red_bed', [44, 64, 8]);
    assert.deepEqual(told(), ['You came across a village at 30, 64, 0: 30 blocks east.']);
    // Who hears of both at once hears of the village alone.
    const late = world();
    late.see('oak_door', [30, 64, 0]);
    late.wait(10_000);
    const [asHouse] = late.sights.fresh();
    late.see('bell', [34, 64, 0], [35, 64, 0]);
    late.wait(10_000);
    const [asVillage] = late.sights.fresh();
    assert.equal(asHouse.line([asHouse.what], HERE), null);
    assert.match(asVillage.line([asVillage.what], HERE).text, /a village at/);
    assert.ok(asVillage.rarity > asHouse.rarity);
});

test('a mixed site names what stands there, and chests and beds make it rarer', () => {
    const { see, sights, told, wait } = world();
    see('chest', [10, 64, 0], [12, 64, 0]);
    see('furnace', [11, 64, 0]);
    see('white_bed', [14, 64, 0]);
    see('oak_door', [60, 64, 0]);
    wait(10_000);
    const notes = sights.fresh();
    assert.deepEqual(notes.map(({ rarity, name }) => [rarity, name]), [[7, 'chest'], [4, 'oak_door']]);
    assert.equal(notes[0].line([notes[0].what], HERE).text, 'You came across 2 chest, furnace, white_bed at 10, 64, 0: 10 blocks east.');
    assert.deepEqual(told(), []);
});

test('nothing of a world is told of once the bot has left it', () => {
    const { see, sights, wait } = world();
    see('diamond_ore', [4, 64, 0]);
    wait(5000);
    const [note] = sights.fresh();
    assert.ok(note.line([note.what], HERE));
    sights.close();
    assert.equal(note.line([note.what], HERE), null);
});

test('plain ground, trees and water are nothing to remark on', () => {
    const { see, told } = world();
    for (const name of ['stone', 'grass_block', 'oak_log', 'oak_leaves', 'water', 'sand', 'dandelion', 'torch', 'cobblestone', 'oak_planks', 'glass', 'hay_block']) see(name, [5, 64, see.length]);
    assert.deepEqual(told(), []);
});

test('what an answer names is told at once, and not to who reads that answer', () => {
    const { sights, see, told, toldUnder } = world();
    see('chest', [10, 64, 0]);
    see('furnace', [12, 64, 0]);
    see('nether_portal', [0, 64, 40]);
    see('red_bed', [90, 64, 0]);
    sights.answered('There is 1 chest.', [{ x: 10, y: 64, z: 0, name: 'chest' }, { x: 0, y: 64, z: 40, name: 'nether_portal' }]);
    const both = ['You came across chest, furnace at 10, 64, 0: 10 blocks east.', 'You came across a nether portal at 0, 64, 40: 40 blocks south.'];
    assert.deepEqual(toldUnder('There is 1 chest.'), [[], both]);
    assert.deepEqual(told(), ['You came across red_bed at 90, 64, 0: 90 blocks east.'], 'the one it left out is told in its time');
});

test('an answer that names a house has not told of the village it turns out to stand in', () => {
    const { sights, see, toldUnder, wait } = world(), house = { x: 30, y: 64, z: 0, name: 'white_bed' };
    see('white_bed', [30, 64, 0]);
    sights.answered('There is 1 bed.', [house]);
    assert.deepEqual(toldUnder('There is 1 bed.')[0], []);
    see('oak_door', [34, 64, 0]);
    see('bell', [36, 64, 0]);
    wait(10_000);
    assert.deepEqual(toldUnder('There is 1 bed.')[0], ['You came across a village at 30, 64, 0: 30 blocks east.']);

    const other = world();
    other.see('white_bed', [30, 64, 0]);
    other.see('bell', [34, 64, 0], [36, 64, 0]);
    other.sights.answered('There is a village.', [{ ...house, as: VILLAGE }]);
    assert.deepEqual(other.toldUnder('There is a village.'), [[], ['You came across a village at 30, 64, 0: 30 blocks east.']]);
});

test('an answer counts for a note that another reader had a moment before it, and for a cave', () => {
    const { sights } = world(), mouth = { x: 20, y: 64, z: 0 };
    sights.add(CAVE, mouth, { down: true });
    const [note] = sights.fresh();
    assert.equal(note.line([note.what], HERE).text, 'You came across a cave opening, going down, at 20, 64, 0: 20 blocks east.');
    assert.equal(note.said, null);
    sights.answered('A cave.', [{ ...mouth, as: CAVE }]);
    assert.equal(note.said, 'A cave.');
});

test('the bot\'s own chest in an answer tells nothing of a house near it', () => {
    const { memory, sights, see, told } = world();
    memory.cells.tag(4, 64, 0, 'kept');
    see('chest', [4, 64, 0]);
    see('oak_door', [14, 64, 0]);
    sights.answered('There is 1 chest.', [{ x: 4, y: 64, z: 0, name: 'chest' }]);
    assert.deepEqual(told({ after: 0 }), []);
    assert.deepEqual(told(), ['You came across oak_door at 14, 64, 0: 14 blocks east.']);
});
