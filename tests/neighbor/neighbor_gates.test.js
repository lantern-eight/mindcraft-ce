// SPDX-License-Identifier: CC0-1.0
// Gates and doors left as found: one the bot opens on a walk is shut behind it, from a block past it, and one it
// found open is left open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createGateCloser, isHandGate } from '../../src/agent/neighbor/gates.js';
import { guardGates } from '../../src/agent/neighbor/enforce.js';
import { attach } from '../helpers/attach.js';
import { gateCloser } from '../../src/agent/neighbor/install.js';
import minecraftData from 'minecraft-data';
import Vec3 from 'vec3';
import { GAME_VERSION } from '../helpers/game_version.js';

// A row of cells along x at y 64, with a fence gate at x 2.
const GATE = { x: 2, y: 64, z: 0 };
const node = (x, toPlace = []) => ({ x: x + 0.5, y: 64, z: 0.5, toBreak: [], toPlace });
const opens = () => ({ ...GATE, dx: 0, dy: 0, dz: 0, useOne: true });
const sameCell = (a, b) => Math.floor(a.x) === b.x && Math.floor(a.y) === b.y && Math.floor(a.z) === b.z;

function gateWorld({ open = false } = {}) {
    const state = { open, occupied: false, now: 0 };
    const read = position => (sameCell(position, GATE) ? { name: 'oak_fence_gate', open: state.open } : { name: 'grass_block', open: null });
    const closer = createGateCloser({ read, occupied: () => state.occupied, now: () => state.now });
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
    // The next walk, from a block past it, gets no click while the cow is still there: the bot would stop for it
    // and pass it over, on every route the pathfinder hands over while it searches.
    path = [node(3), node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 3.5, y: 64, z: 0.5 }), 0);
    assert.deepEqual(closingOf(path), []);
    assert.deepEqual(closer.pending(), [GATE]);
    // Once it is clear, a route shuts it first.
    state.occupied = false;
    path = [node(3), node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 3.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(path), [0]);
    assert.equal(click(GATE), true);
    assert.equal(state.open, false);
});

test('a gate out of reach gets no click, and stays the bot\'s to shut until it is forgotten', () => {
    const { state, closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);
    assert.equal(closer.addClosingSteps([node(12), node(13)], { x: 11.5, y: 64, z: 0.5 }), 0);
    assert.deepEqual(closer.pending(), [GATE]);
    // Two blocks to the side but six down, in a cellar: close along the ground, out of reach of the eyes.
    const below = [{ x: 4.5, y: 58, z: 0.5, toBreak: [], toPlace: [] }, { x: 5.5, y: 58, z: 0.5, toBreak: [], toPlace: [] }];
    assert.equal(closer.addClosingSteps(below, { x: 4.5, y: 58, z: 0.5 }), 0);
    assert.deepEqual(closer.pending(), [GATE]);
    // Back up beside it, a route shuts it.
    const path = [node(4), node(5)];
    assert.equal(closer.addClosingSteps(path, { x: 4.5, y: 64, z: 0.5 }), 1);
    assert.deepEqual(closingOf(path), [0]);
    // A gate left longer than a couple of minutes is let go.
    state.now += 121_000;
    assert.equal(closer.addClosingSteps([node(4), node(5)], { x: 4.5, y: 64, z: 0.5 }), 0);
    assert.deepEqual(closer.pending(), []);
});

test('once the walk is done with, a click on its gate is a plain click', () => {
    const { state, closer, click } = gateWorld();
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    click(GATE);                  // opened on the way in
    closer.endWalk();             // stopped before the click that shuts it
    state.open = false;           // a player shuts it
    assert.equal(click(GATE), true, 'a skill asked to open it opens it');
    assert.equal(state.open, true);
    assert.deepEqual(closer.pending(), [GATE], 'and it is the bot\'s to shut again');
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

    // A walk stopped between its two clicks leaves no click waiting: a skill's click on the gate later goes out.
    bot.emit('path_update', { path: [node(1), node(2, [opens()]), node(3), node(4)] });
    await bot.activateBlock({ position: { ...GATE } });
    assert.equal(state.open, true);
    for (const event of ['path_stop', 'goal_reached', 'path_reset', 'goal_updated', 'death']) {
        bot.emit('path_update', { path: [node(1), node(2, [opens()]), node(3), node(4)] });
        await bot.activateBlock({ position: { ...GATE } }); // opened (it was shut below)
        bot.emit(event);
        state.open = false; // a player shuts it
        const before = clicked.length;
        await bot.activateBlock({ position: { ...GATE } });
        assert.equal(clicked.length, before + 1, `after ${event}, the click went out`);
        state.open = false;
    }
    stop();
    for (const event of ['path_update', 'path_stop', 'goal_reached', 'path_reset', 'goal_updated', 'death']) assert.equal(bot.listenerCount(event), 0, event);
});

test('on a bot, only a player or a mob in the gate holds it open: not an item, an orb or an arrow lying there', () => {
    const state = { open: false };
    const at = (x, y, z) => new Vec3(x, y, z);
    const bot = { registry: minecraftData(GAME_VERSION), entity: { id: 0, position: at(3.5, 64, 0.5) }, entities: {} };
    bot.entities[0] = bot.entity;
    const blockAt = (x, y, z) => (sameCell({ x, y, z }, GATE)
        ? { name: 'oak_fence_gate', open: state.open, getProperties() { return { open: state.open }; } }
        : { name: 'grass_block', getProperties() { return {}; } });
    const closer = gateCloser(bot, { blockAt, javaName: name => name, edition: () => ({ builderProps: block => block.getProperties() }) });
    const click = position => {
        const way = closer.beforeClick(position);
        if (!way.click) return false;
        state.open = !state.open;
        closer.afterClick(position, way);
        return true;
    };
    const lying = [['item', 1], ['experience_orb', 2], ['arrow', 3]];
    for (const [name, id] of lying) bot.entities[id] = { id, name, type: 'other', position: at(2.5, 64, 0.5) };
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    assert.equal(click(GATE), true, 'opened');
    assert.equal(click(GATE), true, 'and shut over the egg, the orb and the arrow');
    assert.equal(state.open, false);

    bot.entities[4] = { id: 4, name: 'cow', type: 'other', position: at(2.5, 64, 0.5) };
    closer.addClosingSteps([node(1), node(2, [opens()]), node(3), node(4)], { x: 0.5, y: 64, z: 0.5 });
    assert.equal(click(GATE), true, 'opened');
    assert.equal(click(GATE), false, 'not shut on the cow');
    assert.equal(state.open, true);
});
