// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules: is an animal fenced in? Small hand-built worlds, read through a stand-in reader the way
// the rule is handed what the bot knows. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureWorld } from '../helpers/fixture_world.js';
import { createPenJudge, isPenned } from '../../src/agent/neighbor/pens.js';

/** A reader over a fixture world, as install.js makes one: a cell's name and whether it stops a body. */
function readerOf(world, { hidden = () => false } = {}) {
    return (x, y, z) => {
        if (hidden(x, y, z)) return null;
        const id = world.getStateId(x, y, z);
        if (id == null) return null;
        const block = world.registry.blocksByStateId[id];
        return { name: block.name, solid: block.boundingBox === 'block' };
    };
}

/** A grass field at y 0, with air over it. */
function field() {
    const world = fixtureWorld({ min: [-40, -4, -40], max: [40, 16, 40] });
    world.fill('grass_block', [-40, 0, -40], [40, 0, 40]);
    return world;
}

/** A ring of `block` one high round the box from (x0, z0) to (x1, z1), standing on the field. */
function ring(world, block, [x0, z0], [x1, z1], y = 1) {
    for (let x = x0; x <= x1; x++) { world.set(block, x, y, z0); world.set(block, x, y, z1); }
    for (let z = z0; z <= z1; z++) { world.set(block, x0, y, z); world.set(block, x1, y, z); }
}

test('an animal inside a ring of fence is penned, and one outside it is not', () => {
    const world = field();
    ring(world, 'oak_fence', [0, 0], [8, 6]);
    const read = readerOf(world);
    assert.equal(isPenned(read, { x: 4, y: 1, z: 3 }), true);
    assert.equal(isPenned(read, { x: 12, y: 1, z: 3 }), false, 'beside the pen, on open ground');
    assert.equal(isPenned(read, { x: 4.6, y: 1.0, z: 3.2 }), true, 'a mob\'s position is not a whole number');
});

test('a gate in the fence keeps the pen shut, and a gap in it does not', () => {
    const world = field();
    ring(world, 'oak_fence', [0, 0], [8, 6]);
    world.set('oak_fence_gate', 4, 1, 0);
    assert.equal(isPenned(readerOf(world), { x: 4, y: 1, z: 3 }), true);
    world.set('air', 4, 1, 0);
    assert.equal(isPenned(readerOf(world), { x: 4, y: 1, z: 3 }), false, 'the animal can walk out');
});

test('walls and built blocks two high pen an animal in; a hollow in the ground does not', () => {
    const world = field();
    ring(world, 'cobblestone_wall', [0, 0], [6, 6]);
    assert.equal(isPenned(readerOf(world), { x: 3, y: 1, z: 3 }), true);

    const barn = field();
    ring(barn, 'oak_planks', [0, 0], [6, 6]);
    assert.equal(isPenned(readerOf(barn), { x: 3, y: 1, z: 3 }), false, 'one block high: an animal jumps it');
    ring(barn, 'oak_planks', [0, 0], [6, 6], 2);
    assert.equal(isPenned(readerOf(barn), { x: 3, y: 1, z: 3 }), true, 'two high: a barn');

    // A pit two deep, all natural ground: the animal can't get out, but nobody put it there.
    const pit = field();
    pit.fill('stone', [-10, -3, -10], [10, -1, 10]);
    pit.fill('air', [2, -1, 2], [4, 0, 4]);
    assert.equal(isPenned(readerOf(pit), { x: 3, y: -1, z: 3 }), false);
    // A path or a carpet on the floor of it holds nothing in.
    pit.set('dirt_path', 2, -2, 2);
    pit.set('white_carpet', 4, -1, 4);
    assert.equal(isPenned(readerOf(pit), { x: 3, y: -1, z: 3 }), false);
});

test('a step up beside the fence does not let the animal over it', () => {
    const world = field();
    ring(world, 'oak_fence', [0, 0], [8, 6]);
    // A fence is a block and a half high: the cell over it is free, and still no way out.
    assert.equal(isPenned(readerOf(world), { x: 1, y: 1, z: 1 }), true);
    // A block inside, right against the fence, is a step up and over.
    world.set('dirt', 1, 1, 3);
    assert.equal(isPenned(readerOf(world), { x: 4, y: 1, z: 3 }), false);
});

test('a pen on a slope, and one with water in it, are still pens', () => {
    const world = field();
    world.fill('grass_block', [4, 1, 0], [8, 1, 6]);
    for (let x = 0; x <= 8; x++) for (const z of [0, 6]) world.set('oak_fence', x, x >= 4 ? 2 : 1, z);
    for (let z = 0; z <= 6; z++) { world.set('oak_fence', 0, 1, z); world.set('oak_fence', 8, 2, z); }
    world.set('water', 2, 0, 3);
    const read = readerOf(world);
    assert.equal(isPenned(read, { x: 2, y: 1, z: 2 }), true, 'from the low end');
    assert.equal(isPenned(read, { x: 6, y: 2, z: 3 }), true, 'from the high end');
});

test('a paddock too big to be one small pen is open country', () => {
    const world = field();
    ring(world, 'oak_fence', [-30, -30], [30, 30]);
    assert.equal(isPenned(readerOf(world), { x: 0, y: 1, z: 0 }), false);
});

test('what the bot has not seen is no way out, and no fence either', () => {
    // The bot sees the near side of a pen only: the far cells are unknown, the fence it sees is a fence.
    const world = field();
    ring(world, 'oak_fence', [0, 0], [8, 6]);
    assert.equal(isPenned(readerOf(world, { hidden: x => x > 5 }), { x: 3, y: 1, z: 3 }), true);
    // Open ground whose far side is out of sight has no fence in it.
    const open = field();
    assert.equal(isPenned(readerOf(open, { hidden: (x, y, z) => Math.abs(x) > 4 || Math.abs(z) > 4 }), { x: 0, y: 1, z: 0 }), false);
    // A cell the bot knows nothing of at all.
    assert.equal(isPenned(() => null, { x: 0, y: 1, z: 0 }), false);
});

test('a wild animal beside a wall, with the rest of what is round it unseen, is not penned', () => {
    // A house wall two high on one side; the bot sees a patch of grass round the cow and nothing past it. What
    // holds the walk in is mostly what the bot hasn't seen, not something built.
    const world = field();
    for (let x = 0; x <= 8; x++) { world.set('oak_planks', x, 1, 0); world.set('oak_planks', x, 2, 0); }
    const patch = (x, y, z) => x < 1 || x > 7 || z > 4;
    assert.equal(isPenned(readerOf(world, { hidden: patch }), { x: 4, y: 1, z: 2 }), false);
    // With the bot seeing more of it, a fence round the patch it sees is a pen again.
    ring(world, 'oak_fence', [0, 0], [8, 5]);
    assert.equal(isPenned(readerOf(world), { x: 4, y: 1, z: 2 }), true);
});

test('an animal in view stands somewhere, whether or not the bot has seen the cell it stands in', () => {
    // The bot sees the cow over the fence, and the fence, but no ray of its sight ended in the cow's own cell.
    const world = field();
    ring(world, 'oak_fence', [0, 0], [8, 6]);
    const read = readerOf(world, { hidden: (x, y, z) => x === 4 && y === 1 && z === 3 });
    assert.equal(isPenned(read, { x: 4.5, y: 1, z: 3.5 }), true);
    // The floor under it unseen as well: the cells beside it still say what holds it in.
    const more = readerOf(world, { hidden: (x, y, z) => x === 4 && z === 3 });
    assert.equal(isPenned(more, { x: 4.5, y: 1, z: 3.5 }), true);
});

test('the judge keeps an answer for a mob for a few seconds, while it stays in its cell', () => {
    const world = field();
    ring(world, 'oak_fence', [0, 0], [8, 6]);
    let reads = 0, time = 0;
    const read = readerOf(world);
    const judge = createPenJudge({ read: (x, y, z) => { reads++; return read(x, y, z); }, now: () => time });
    const cow = { id: 5, position: { x: 4.5, y: 1, z: 3.5 } };
    assert.equal(judge.penned(cow), true);
    const first = reads;
    assert.equal(judge.penned(cow), true);
    assert.equal(reads, first, 'asked again at once: not worked out again');
    cow.position = { x: 5.5, y: 1, z: 3.5 };
    judge.penned(cow);
    assert.ok(reads > first, 'it moved: worked out again');
    const moved = reads;
    time += 60000;
    world.set('air', 4, 1, 0);
    assert.equal(judge.penned(cow), false, 'and again once the answer is old: the gate is gone');
    assert.ok(reads > moved);
});
