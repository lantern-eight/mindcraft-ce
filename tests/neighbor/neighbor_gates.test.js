// SPDX-License-Identifier: CC0-1.0
// Gates and doors left as found: one the bot opens on a walk is shut behind it, from a block past it, and one it
// found open is left open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createGateCloser, isHandGate } from '../../src/agent/neighbor/gates.js';
import { guardGates } from '../../src/agent/neighbor/enforce.js';
import { attach } from '../helpers/attach.js';

// A row of cells along x at y 64, with a fence gate at x 2.
const GATE = { x: 2, y: 64, z: 0 };
const node = (x, toPlace = []) => ({ x: x + 0.5, y: 64, z: 0.5, toBreak: [], toPlace });
const opens = () => ({ ...GATE, dx: 0, dy: 0, dz: 0, useOne: true });
const sameCell = (a, b) => Math.floor(a.x) === b.x && Math.floor(a.y) === b.y && Math.floor(a.z) === b.z;

function gateWorld({ open = false } = {}) {
    const state = { open, occupied: false };
    const read = position => (sameCell(position, GATE) ? { name: 'oak_fence_gate', open: state.open } : { name: 'grass_block', open: null });
    const closer = createGateCloser({ read, occupied: () => state.occupied });
    // A click as the bot makes one: asked first, then the gate turns, then told.
    const click = position => {
        const way = closer.beforeClick(position);
        if (!way.click) return false;
        if (sameCell(position, GATE)) state.open = !state.open;
        closer.afterClick(position, way);
        return true;
    };
    return { state, closer, click };
}

const closingOf = path => path.flatMap((n, i) => (n.toPlace ?? []).filter(step => step.closing).map(() => i));

test('fence gates and doors a hand opens are gates; iron doors and other blocks are not', () => {
    for (const name of ['oak_fence_gate', 'fence_gate', 'spruce_door', 'wooden_door', 'copper_door']) assert.equal(isHandGate(name), true, name);
    for (const name of ['iron_door', 'oak_trapdoor', 'oak_fence', 'stone']) assert.equal(isHandGate(name), false, name);
});

test('a gate the route opens is shut from the node after the one a block past it', () => {
    const { state, closer, click } = gateWorld();
    const path = [node(1), node(2, [opens()]), node(3), node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(path), [3], 'clicked when the bot stands at x 3, making for x 4');
    assert.equal(path[3].toPlace[0].useOne, true, 'a click, as the pathfinder makes the one that opens it');
    assert.equal(click(GATE), true, 'opened on the way in');
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), [GATE]);
    assert.equal(click(GATE), true, 'and shut from past it');
    assert.equal(state.open, false);
    assert.deepEqual(closer.pending(), []);
});

test('a route that ends a block past the gate gets a last node where the bot stands, to shut it from', () => {
    const { closer } = gateWorld();
    const path = [node(1), node(2, [opens()]), node(3)];
    closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 });
    assert.equal(path.length, 4);
    assert.deepEqual([path[3].x, path[3].y, path[3].z], [path[2].x, path[2].y, path[2].z]);
    assert.deepEqual(path[3].toBreak, []);
    assert.deepEqual(closingOf(path), [3]);
    const endsInIt = [node(1), node(2, [opens()])];
    assert.equal(closer.addClosingSteps(endsInIt, { x: 0.5, y: 64, z: 0.5 }), 0, 'the bot would shut it on itself');
});

test('a route that walks back through the gate leaves it open', () => {
    const { closer } = gateWorld();
    const path = [node(1), node(2, [opens()]), node(3), node(2), node(1)];
    assert.equal(closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 }), 0);
});

test('a gate the bot found open is left open', () => {
    const { closer, click } = gateWorld({ open: true });
    // The pathfinder plans no click through an open gate, so nothing is added to shut.
    assert.equal(closer.addClosingSteps([node(1), node(2), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 }), 0);
    // A skill's own click on it (a door used and shut) is no gate of the bot's to shut later.
    click(GATE);
    assert.deepEqual(closer.pending(), []);
});

test('the click that shuts it is passed over when it is shut already, or someone stands in it', () => {
    const { state, closer, click } = gateWorld();
    let path = [node(1), node(2, [opens()]), node(3), node(4)];
    closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 });
    click(GATE);                  // opened
    state.open = false;           // someone else shut it
    assert.equal(click(GATE), false, 'not clicked open again');
    assert.equal(state.open, false);
    assert.deepEqual(closer.pending(), []);

    path = [node(1), node(2, [opens()]), node(3), node(4)];
    closer.addClosingSteps(path, { x: 0.5, y: 64, z: 0.5 });
    click(GATE);                  // opened again
    state.occupied = true;        // a cow follows the bot through
    assert.equal(click(GATE), false, 'not shut on it');
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), [GATE], 'still the bot\'s to shut');
    // The next walk, from a block past it, shuts it first, once it is clear.
    state.occupied = false;
    path = [node(3), node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 3.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(path), [0]);
    assert.equal(click(GATE), true);
    assert.equal(state.open, false);
});

test('a gate the bot opened and walked out of reach of is let go', () => {
    const { closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);
    assert.equal(closer.addClosingSteps([node(12), node(13)], { x: 11.5, y: 64, z: 0.5 }), 0);
    assert.deepEqual(closer.pending(), []);
});

test('a bot still in the gate shuts it from the first node out of it', () => {
    const { closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);
    const path = [node(2), node(3), node(4)];
    closer.addClosingSteps(path, { x: 2.5, y: 64, z: 0.5 });
    assert.deepEqual(closingOf(path), [2]);
});

test('guarded, each route is handed over before it is walked, and the bot\'s clicks go through the closer', async () => {
    const { state, closer } = gateWorld();
    const clicked = [];
    const bot = Object.assign(new EventEmitter(), {
        entity: { position: { x: 0.5, y: 64, z: 0.5 } },
        activateBlock: async block => { clicked.push(block.position); if (sameCell(block.position, GATE)) state.open = !state.open; },
    });
    const stop = attach(bot, ctx => { guardGates(ctx, closer); return ctx.stop; });
    const results = { path: [node(1), node(2, [opens()]), node(3), node(4)] };
    bot.emit('path_update', results);
    assert.deepEqual(closingOf(results.path), [3]);
    await bot.activateBlock({ position: { ...GATE } });
    assert.equal(state.open, true);
    state.open = false; // shut by someone else before the bot got past
    await bot.activateBlock({ position: { ...GATE } });
    assert.equal(clicked.length, 1, 'the shutting click was passed over');
    stop();
    assert.equal(bot.listenerCount('path_update'), 0);
});
